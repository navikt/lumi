import { expect, type Page, test } from "@playwright/test";

// The e2e server runs outside Nais, so the dashboard calls its own
// environment "Lokalt" and links to all three deployed ones.
const FRONT_PAGES = [
  ["Prod", "https://lumi-dashboard.ansatt.nav.no/"],
  ["Dev", "https://lumi-dashboard.ansatt.dev.nav.no/"],
  ["Demo", "https://lumi-dashboard-demo.ekstern.dev.nav.no/"],
] as const;

// ThemeProvider adds the theme class in an effect, so it marks hydration.
async function waitForHydration(page: Page) {
  await expect(page.locator("body > .app-theme-root")).toHaveClass(
    /(^|\s)(light|dark)(\s|$)/,
  );
}

function currentEnvironment(page: Page) {
  return page
    .getByRole("banner")
    .getByRole("navigation", { name: "Miljø" })
    .getByRole("button", { name: "Lokalt" });
}

async function expectMenuBesideLogo(page: Page) {
  // The header is measured with the font it is shown in.
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const header = page.getByRole("banner");
  const logo = await header
    .getByRole("link", {
      name: "Lumi Dashboard - gå til forsiden",
      exact: true,
    })
    .boundingBox();
  const menu = await header
    .getByRole("navigation", { name: "Hovedmeny" })
    .boundingBox();
  if (!logo || !menu) throw new Error("The header has no logo or no menu");

  const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
  expect(Math.abs(middle(logo) - middle(menu))).toBeLessThan(2);
}

test.describe("Environment switcher", () => {
  for (const path of ["/", "/feedback", "/export", "/surveyverksted"]) {
    test(`${path} names the environment and links to the others`, async ({
      page,
    }) => {
      await page.goto(path);
      await waitForHydration(page);
      await expectMenuBesideLogo(page);

      await currentEnvironment(page).click();
      for (const [name, frontPage] of FRONT_PAGES) {
        await expect(page.getByRole("menuitem", { name })).toHaveAttribute(
          "href",
          frontPage,
        );
      }
    });
  }

  test("opens the front page of the chosen environment", async ({ page }) => {
    // Answered here, so the test never reaches the deployed dashboard.
    await page.route("https://lumi-dashboard.ansatt.dev.nav.no/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>Dev</title>" }),
    );
    await page.goto("/feedback?team=team-esyfo");
    await waitForHydration(page);

    await currentEnvironment(page).click();
    await page.getByRole("menuitem", { name: "Dev" }).click();

    await expect(page).toHaveURL("https://lumi-dashboard.ansatt.dev.nav.no/");
  });

  test("gives way to the menu where the header is narrow", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto("/");

    await expect(currentEnvironment(page)).toBeVisible();
    await expectMenuBesideLogo(page);

    await page.setViewportSize({ width: 1023, height: 800 });
    await expect(currentEnvironment(page)).toBeHidden();
    await expectMenuBesideLogo(page);
  });
});
