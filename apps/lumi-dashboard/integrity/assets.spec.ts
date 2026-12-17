import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

const cdn = "https://cdn.nav.no/team-esyfo/lumi-dashboard/client/assets/";
const directory = ".output/public/assets/";
let files: string[];
test.beforeAll(async () => {
  files = (await readdir(directory)).filter((name) => /\.(js|css)$/.test(name));
});

async function serveBuild(page: Page, change?: RegExp) {
  const requested = new Set<string>();
  await page.route("https://cdn.nav.no/**", async (route) => {
    const url = route.request().url();
    if (!url.startsWith(cdn)) return route.abort();
    const name = url.slice(cdn.length);
    if (!files.includes(name)) return route.abort();
    requested.add(name);
    const bytes = await readFile(directory + name);
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      contentType: name.endsWith(".css")
        ? "text/css"
        : "application/javascript",
      body: change?.test(name)
        ? Buffer.concat([bytes, Buffer.from("\n/* changed */")])
        : bytes,
    });
  });
  return requested;
}

const lazyRoute = /^feedback-.*\.js$/;

test("the production document authenticates the whole build and can load a new route", async ({
  page,
}) => {
  const requested = await serveBuild(page);
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  const response = await page.goto("/");
  const map = page.locator('script[type="importmap"]');
  const nonce = await map.evaluate((script: HTMLScriptElement) => script.nonce);
  expect(nonce).toBeTruthy();
  expect(response?.headers()["content-security-policy"]).toContain(
    `'nonce-${nonce}'`,
  );
  const { integrity } = JSON.parse((await map.textContent()) ?? "{}");
  for (const name of files) {
    const bytes = await readFile(directory + name);
    expect(integrity[cdn + name]).toBe(
      "sha384-" + createHash("sha384").update(bytes).digest("base64"),
    );
  }
  const tags = await page
    .locator('script[src],link[rel="modulepreload"],link[rel="stylesheet"]')
    .evaluateAll((elements) =>
      elements.map((tag) => ({
        url: tag.getAttribute("src") ?? tag.getAttribute("href") ?? "",
        hash: tag.getAttribute("integrity"),
        cors: tag.getAttribute("crossorigin"),
      })),
    );
  expect(tags.some(({ url }) => url.endsWith(".css"))).toBe(true);
  await expect(
    page.locator('script[type="module"][src][integrity]'),
  ).toHaveCount(1);
  for (const { url, hash, cors } of tags) {
    expect(hash).toBeTruthy();
    expect(hash).toBe(integrity[url]);
    expect(cors).toBe("anonymous");
  }
  expect([...requested].some((name) => lazyRoute.test(name))).toBe(false);
  await page.getByRole("link", { name: "Tilbakemeldinger" }).click();
  await expect(page.getByRole("table").first()).toBeVisible();
  expect([...requested].some((name) => lazyRoute.test(name))).toBe(true);
  expect(failures).toEqual([]);
});

for (const [kind, pattern] of [
  ["entry", /^index-.*\.js$/],
  ["stylesheet", /\.css$/],
  ["lazy route", lazyRoute],
] as const) {
  test(`Chromium rejects a changed ${kind}`, async ({ page }) => {
    const requested = await serveBuild(page, pattern);
    const refusal = page.waitForEvent(
      "console",
      (message) =>
        message.type() === "error" &&
        message.text().includes("valid digest") &&
        [...requested].some(
          (name) => pattern.test(name) && message.text().includes(cdn + name),
        ),
    );
    await page.goto("/");
    if (pattern === lazyRoute) {
      expect([...requested].some((name) => pattern.test(name))).toBe(false);
      await page.getByRole("link", { name: "Tilbakemeldinger" }).click();
    }
    await refusal;
  });
}
