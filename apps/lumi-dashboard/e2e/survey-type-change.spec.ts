import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const TO_CUSTOM = "Bytt til Custom";
const TO_DISCOVERY = "Bytt til Discovery";

async function createDiscoveryDraft(page: Page, name: string) {
  await page.goto("/surveyverksted");
  await page
    .getByRole("radio", { name: /Hva kommer brukerne for å gjøre\?/ })
    .check();
  await page.getByLabel("Navn på utkastet").fill(name);
  await page.getByRole("button", { name: "Opprett utkast" }).click();
}

/** The type beside the draft's name, and what it opens. */
const typeButton = (page: Page, type: string) =>
  page.getByRole("button", { name: `Surveytype: ${type}`, exact: true });
const typeExplanation = (page: Page, type: string) =>
  page.getByRole("dialog", { name: `Surveytype: ${type}`, exact: true });
const confirmation = (page: Page, change: string) =>
  page.getByRole("dialog", { name: `${change}?`, exact: true });

/** Changes the type from the button beside the draft's name. */
async function changeType(page: Page, from: string, change: string) {
  await typeButton(page, from).click();
  await typeExplanation(page, from)
    .getByRole("button", { name: change, exact: true })
    .click();
  await confirmation(page, change)
    .getByRole("button", { name: change, exact: true })
    .click();
}

async function saved(page: Page) {
  await expect(page.locator('[data-state="saved"]')).toBeVisible();
}

async function openAdvancedEditor(page: Page) {
  await page.getByText("Avanserte innstillinger", { exact: true }).click();
  await page.getByRole("button", { name: "Åpne avansert redigering" }).click();
}

test("explains a fixed question and unlocks it where the author is editing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await createDiscoveryDraft(page, "Hva savner brukerne?");

  // The type explains itself, in terms of the questions the author can see.
  await typeButton(page, "Discovery").click();
  const discovery = typeExplanation(page, "Discovery");
  await expect(
    discovery.getByText(
      "Brukeren skriver oppgaven med egne ord og svarer på om hen fikk gjort den.",
    ),
  ).toBeVisible();
  await expect(discovery.getByRole("listitem")).toHaveText([
    "«Hva kom du hit for å gjøre i dag?»",
    "«Fikk du gjort det?»",
  ]);
  await page.keyboard.press("Escape");
  await expect(discovery).toBeHidden();

  await page
    .getByRole("button", { name: "Spørsmål 2 · Fikk du gjort det?" })
    .click();
  const editor = page.getByRole("region", { name: "Rediger spørsmål" });
  await expect(
    editor.getByRole("heading", { name: "Fast spørsmål i Discovery" }),
  ).toBeVisible();
  await expect(
    editor.getByText(
      /bruker svarene til å vise hvor mange som fikk gjort det de kom for/,
    ),
  ).toBeVisible();
  const change = editor.getByRole("button", { name: TO_CUSTOM });
  const dialog = confirmation(page, TO_CUSTOM);
  await change.focus();
  await change.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("listitem")).toHaveText([
    "«Hva kom du hit for å gjøre i dag?»",
    "«Fikk du gjort det?»",
  ]);
  await expect(
    dialog.getByText(/uten oversikten over oppgavene som går igjen/),
  ).toBeVisible();
  await page.evaluate(() =>
    Promise.allSettled(
      document.getAnimations().map((animation) => animation.finished),
    ),
  );
  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await dialog.getByRole("button", { name: "Avbryt" }).click();
  await expect(change).toBeFocused();
  await expect(
    editor.getByRole("button", { name: "Legg til svaralternativ" }),
  ).toHaveCount(0);

  await change.click();
  await dialog.getByRole("button", { name: TO_CUSTOM }).click();
  await expect(editor.getByLabel("Spørsmålstekst")).toBeFocused();
  await expect(editor.getByLabel("Spørsmålstekst")).toHaveValue(
    "Fikk du gjort det?",
  );
  await expect(
    editor.getByRole("heading", { name: "Fast spørsmål i Discovery" }),
  ).toHaveCount(0);

  // The way back is offered for as long as the questions still fit.
  const custom = typeExplanation(page, "Custom");
  await typeButton(page, "Custom").click();
  await expect(
    custom.getByText(
      "Custom har ingen faste spørsmål. Spørsmålene passer fortsatt til Discovery.",
    ),
  ).toBeVisible();
  await expect(
    custom.getByRole("button", { name: TO_DISCOVERY }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await editor.getByRole("button", { name: "Legg til svaralternativ" }).click();
  await editor
    .getByRole("textbox", { name: "Alternativ 4", exact: true })
    .fill("Vet ikke");
  await typeButton(page, "Custom").click();
  await expect(
    custom.getByText("Custom har ingen faste spørsmål.", { exact: true }),
  ).toBeVisible();
  await expect(custom.getByRole("button", { name: TO_DISCOVERY })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await saved(page);
  await page.reload();
  await typeButton(page, "Custom").click();
  await expect(custom.getByRole("button", { name: TO_DISCOVERY })).toHaveCount(
    0,
  );
});

test("unlocks a fixed question from its card in advanced editing", async ({
  page,
}) => {
  await createDiscoveryDraft(page, "Oppgaver og svaralternativer");
  await openAdvancedEditor(page);
  await page
    .getByRole("navigation", { name: "Sider i surveyen" })
    .getByRole("button", { name: /Fikk du gjort det/ })
    .click();
  const card = page
    .getByRole("article")
    .filter({ has: page.getByLabel("Spørsmålstekst") });
  await expect(
    card.getByRole("heading", { name: "Fast spørsmål i Discovery" }),
  ).toBeVisible();
  await card.getByRole("button", { name: TO_CUSTOM }).click();
  await confirmation(page, TO_CUSTOM)
    .getByRole("button", { name: TO_CUSTOM })
    .click();
  await expect(card.getByLabel("Spørsmålstekst")).toBeFocused();
  await expect(
    card.getByRole("button", { name: "Legg til alternativ", exact: true }),
  ).toBeVisible();
});

test("keeps the saved type when another tab changes an older draft", async ({
  page,
  context,
}) => {
  await createDiscoveryDraft(page, "Surveytype i to faner");
  await expect(typeButton(page, "Discovery")).toBeVisible();
  const otherTab = await context.newPage();
  await otherTab.goto(page.url());
  const otherEditor = otherTab.getByRole("region", {
    name: "Rediger spørsmål",
  });
  await expect(otherEditor.getByLabel("Spørsmålstekst")).toBeVisible();
  const prompt = page
    .getByRole("region", { name: "Rediger spørsmål" })
    .getByLabel("Spørsmålstekst");
  await prompt.fill("Hvilken oppgave ville du løse?");
  await changeType(page, "Discovery", TO_CUSTOM);
  await saved(page);
  await otherEditor
    .getByLabel("Spørsmålstekst")
    .fill("En endring i en eldre fane");
  await expect(
    otherTab.getByText(/En nyere versjon av utkastet er lagret/),
  ).toBeVisible();
  await page.reload();
  await expect(typeButton(page, "Custom")).toBeVisible();
  await expect(prompt).toHaveValue("Hvilken oppgave ville du løse?");
});

test("keeps advanced undo on cancellation and clears it when the new type is confirmed", async ({
  page,
}) => {
  await createDiscoveryDraft(page, "Oppfølging ved bytte av type");
  await changeType(page, "Discovery", TO_CUSTOM);
  await page
    .getByRole("button", { name: "Spørsmål 3 · Hva hindret deg?" })
    .click();
  const editor = page.getByRole("region", { name: "Rediger spørsmål" });
  await editor
    .getByLabel("Hvordan skal brukeren svare?")
    .selectOption("rating");
  const custom = typeExplanation(page, "Custom");
  const back = custom.getByRole("button", { name: TO_DISCOVERY });
  await typeButton(page, "Custom").click();
  await expect(
    custom.getByText("Custom har ingen faste spørsmål.", { exact: true }),
  ).toBeVisible();
  await expect(back).toHaveCount(0);
  await page.keyboard.press("Escape");

  await openAdvancedEditor(page);
  await page.getByRole("button", { name: "Handlinger for side 3" }).click();
  await page.getByRole("menuitem", { name: "Slett side" }).click();
  const undo = page.getByRole("button", { name: "Angre", exact: true });
  await expect(undo).toBeVisible();
  await typeButton(page, "Custom").click();
  await back.click();
  await confirmation(page, TO_DISCOVERY)
    .getByRole("button", { name: "Avbryt" })
    .click();
  await expect(undo).toBeVisible();
  await typeButton(page, "Custom").click();
  await back.click();
  await confirmation(page, TO_DISCOVERY)
    .getByRole("button", { name: TO_DISCOVERY })
    .click();
  await expect(typeButton(page, "Discovery")).toBeVisible();
  await expect(undo).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Gjenopprett de faste spørsmålene" }),
  ).toHaveCount(0);
});
