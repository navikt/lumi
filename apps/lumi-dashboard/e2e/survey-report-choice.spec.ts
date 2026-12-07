import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("explains the fixed outcome and unlocks it where the author is editing", async ({
  page,
}) => {
  await page.goto("/surveyverksted");
  await page
    .getByRole("radio", { name: /Finne ut hva brukerne kom for å gjøre/ })
    .check();
  await page.getByLabel("Navn på utkastet").fill("Hva savner brukerne?");
  await page.getByRole("button", { name: "Opprett utkast" }).click();
  await page
    .getByRole("button", { name: "Spørsmål 2 · Fikk du gjort det?" })
    .click();
  const editor = page.getByRole("region", { name: "Rediger spørsmål" });
  const change = editor.getByRole("button", { name: "Bytt til egne spørsmål" });
  const dialog = page.getByRole("dialog", { name: "Bytt til egne spørsmål?" });
  await change.focus();
  await change.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText(/faller oversikten.*i Discovery bort/),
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
  await dialog.getByRole("button", { name: "Bytt til egne spørsmål" }).click();
  await expect(editor.getByLabel("Spørsmålstekst")).toBeFocused();
  await expect(editor.getByLabel("Spørsmålstekst")).toHaveValue(
    "Fikk du gjort det?",
  );
  const report = page.getByRole("region", { name: "Rapport i dashboardet" });
  await expect(
    report.getByRole("button", { name: "Bruk Discovery" }),
  ).toBeVisible();
  await editor.getByRole("button", { name: "Legg til svaralternativ" }).click();
  await editor
    .getByRole("textbox", { name: "Alternativ 4", exact: true })
    .fill("Vet ikke");
  await expect(
    report.getByRole("button", { name: "Bruk Discovery" }),
  ).toHaveCount(0);
  await expect(page.locator('[data-state="saved"]')).toBeVisible();
  await page.reload();
  await expect(report.getByRole("heading")).toContainText("Custom");
  await expect(
    report.getByRole("button", { name: "Bruk Discovery" }),
  ).toHaveCount(0);
});

test("opens the same report choice beside the outcome in advanced editing", async ({
  page,
}) => {
  await page.goto("/surveyverksted");
  await page
    .getByRole("radio", { name: /Finne ut hva brukerne kom for å gjøre/ })
    .check();
  await page
    .getByLabel("Navn på utkastet")
    .fill("Oppgaver og svaralternativer");
  await page.getByRole("button", { name: "Opprett utkast" }).click();
  await page.getByText("Avanserte innstillinger", { exact: true }).click();
  await page.getByRole("button", { name: "Åpne avansert redigering" }).click();
  await page
    .getByRole("navigation", { name: "Sider i surveyen" })
    .getByRole("button", { name: /Fikk du gjort det/ })
    .click();
  const card = page
    .getByRole("article")
    .filter({ has: page.getByLabel("Spørsmålstekst") });
  await card.getByRole("button", { name: "Bytt til egne spørsmål" }).click();
  await page
    .getByRole("dialog", { name: "Bytt til egne spørsmål?" })
    .getByRole("button", { name: "Bytt til egne spørsmål" })
    .click();
  await expect(card.getByLabel("Spørsmålstekst")).toBeFocused();
  await expect(
    card.getByRole("button", { name: "Legg til alternativ", exact: true }),
  ).toBeVisible();
});

test("keeps the saved report when another tab changes an older draft", async ({
  page,
  context,
}) => {
  await page.goto("/surveyverksted");
  await page
    .getByRole("radio", { name: /Finne ut hva brukerne kom for å gjøre/ })
    .check();
  await page.getByLabel("Navn på utkastet").fill("Rapportvalg i to faner");
  await page.getByRole("button", { name: "Opprett utkast" }).click();
  const report = page.getByRole("region", { name: "Rapport i dashboardet" });
  await expect(report.getByRole("heading")).toContainText("Discovery");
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
  await report.getByRole("button", { name: "Bytt til egne spørsmål" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Bytt til egne spørsmål" })
    .click();
  await expect(page.locator('[data-state="saved"]')).toBeVisible();
  await otherEditor
    .getByLabel("Spørsmålstekst")
    .fill("En endring i en eldre fane");
  await expect(
    otherTab.getByText(/Utkastet ble ikke lagret.*annen fane/),
  ).toBeVisible();
  await page.reload();
  await expect(report.getByRole("heading")).toContainText("Custom");
  await expect(prompt).toHaveValue("Hvilken oppgave ville du løse?");
});

test("keeps advanced undo on cancellation and clears it when the new report is confirmed", async ({
  page,
}) => {
  await page.goto("/surveyverksted");
  await page
    .getByRole("radio", { name: /Finne ut hva brukerne kom for å gjøre/ })
    .check();
  await page.getByLabel("Navn på utkastet").fill("Oppfølging ved rapportbytte");
  await page.getByRole("button", { name: "Opprett utkast" }).click();
  const report = page.getByRole("region", { name: "Rapport i dashboardet" });
  await report.getByRole("button", { name: "Bytt til egne spørsmål" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Bytt til egne spørsmål" })
    .click();
  await page
    .getByRole("button", { name: "Spørsmål 3 · Hva hindret deg?" })
    .click();
  const editor = page.getByRole("region", { name: "Rediger spørsmål" });
  await editor.getByLabel("Hvordan skal de svare?").selectOption("rating");
  await expect(
    report.getByRole("button", { name: "Bruk Discovery" }),
  ).toHaveCount(0);
  await page.getByText("Avanserte innstillinger", { exact: true }).click();
  await page.getByRole("button", { name: "Åpne avansert redigering" }).click();
  await page.getByRole("button", { name: "Handlinger for side 3" }).click();
  await page.getByRole("menuitem", { name: "Slett side" }).click();
  const undo = page.getByRole("button", { name: "Angre", exact: true });
  await expect(undo).toBeVisible();
  const change = report.getByRole("button", { name: "Bruk Discovery" });
  await change.click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Avbryt" })
    .click();
  await expect(undo).toBeVisible();
  await change.click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Bruk Discovery" })
    .click();
  await expect(report.getByRole("heading")).toContainText("Discovery");
  await expect(undo).toHaveCount(0);
  await expect(
    report.getByRole("button", { name: /Gjenopprett spørsmål/ }),
  ).toHaveCount(0);
});
