import { expect, test } from "@playwright/test";

test("switches a Discovery draft, deletes its success question with its follow-up and can restore both", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/surveyverksted");
  await page
    .getByRole("radio", { name: /Finne ut hva brukerne kom for å gjøre/ })
    .check();
  await page.getByLabel("Navn på utkastet").fill("Oppgaver ved innlogging");
  await page.getByRole("button", { name: "Opprett utkast" }).click();
  await page.waitForURL(/\/surveyverksted\/[0-9a-f-]+/);
  const draft = page.url();

  await page.getByRole("button", { name: "Del med utvikler" }).click();
  await page.getByRole("button", { name: "Del versjon 1" }).click();
  await page.waitForURL(/\/surveyverksted\/revisions\//);
  const revision = page.url();
  const exportCode = page
    .locator("pre")
    .filter({ hasText: "Hva hindret deg?" });
  await page.getByText("Se TypeScript-koden", { exact: true }).click();
  await expect(exportCode).toContainText('"type": "discovery"');
  const original = (await exportCode.textContent()) ?? "";
  await page.goto(draft);

  const report = page.getByRole("region", { name: "Rapport i dashboardet" });
  const switchReport = async (name: string) => {
    await report.getByRole("button", { name, exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name, exact: true })
      .click();
    await expect(page.locator('[data-state="saved"]')).toBeVisible();
  };
  await switchReport("Bytt til egne spørsmål");
  await page.getByRole("button", { name: "Del med utvikler" }).click();
  const sharing = page.getByRole("dialog", { name: "Del med utvikler" });
  await expect(sharing).toContainText(
    "Rapporten er endret fra Discovery i versjon 1 til Custom.",
  );
  await expect(
    sharing.getByRole("button", { name: "Endre survey-ID" }),
  ).toBeVisible();
  await sharing.getByRole("button", { name: "Avbryt" }).click();
  await page.reload();
  await switchReport("Bruk Discovery");
  await switchReport("Bytt til egne spørsmål");
  const success = page.getByRole("button", {
    name: "Spørsmål 2 · Fikk du gjort det?",
    exact: true,
  });
  const blocker = page.getByRole("button", {
    name: "Spørsmål 3 · Hva hindret deg?",
    exact: true,
  });
  await success.click();
  const editor = page.getByRole("region", { name: "Rediger spørsmål" });
  await editor.getByRole("button", { name: "Handlinger", exact: true }).click();
  await page.getByRole("menuitem", { name: "Slett spørsmål" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Slett spørsmål med oppfølginger?",
  });
  await expect(confirmation.getByRole("listitem")).toHaveText(
    "Spørsmål 3 · Hva hindret deg?",
  );
  await confirmation
    .getByRole("button", { name: "Slett spørsmålet og 1 oppfølgingsspørsmål" })
    .click();
  await expect(success).toHaveCount(0);
  await expect(blocker).toHaveCount(0);
  await expect(
    report.getByRole("button", { name: "Bruk Discovery" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Angre", exact: true }).click();
  await expect(success).toBeVisible();
  await expect(blocker).toBeVisible();
  await expect(
    report.getByRole("button", { name: "Bruk Discovery" }),
  ).toBeVisible();
  await expect(page.locator('[data-state="saved"]')).toBeVisible();

  await page.goto(revision);
  await page.getByText("Se TypeScript-koden", { exact: true }).click();
  await expect(exportCode).toHaveText(original);
});

test("edits the last priority question in the simple editor after switching report", async ({
  page,
}) => {
  await page.goto("/surveyverksted");
  await page
    .getByRole("radio", {
      name: /Finne ut hvilke oppgaver brukerne prioriterer/,
    })
    .check();
  await page.getByLabel("Navn på utkastet").fill("Prioritering av oppgaver");
  await page.getByRole("button", { name: "Opprett utkast" }).click();
  await page.getByText("Avanserte innstillinger", { exact: true }).click();
  await page.getByRole("button", { name: "Åpne avansert redigering" }).click();
  const prompt = await page
    .getByRole("textbox", { name: "Spørsmålstekst" })
    .inputValue();
  const switchLabel = "Bytt til egne spørsmål";
  await page
    .getByRole("region", { name: "Rapport i dashboardet" })
    .getByRole("button", { name: switchLabel })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: switchLabel })
    .click();
  const openSimple = page.getByRole("button", {
    name: "Åpne spørsmålet i enkel redigering",
  });
  await openSimple.focus();
  await page.keyboard.press("Enter");
  const editor = page.getByRole("region", { name: "Rediger spørsmål" });
  await expect(editor).toBeFocused();
  const text = editor.getByRole("textbox", { name: "Spørsmålstekst" });
  await expect(text).toHaveValue(prompt);
  await editor.getByRole("button", { name: "Handlinger", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "Slett spørsmål", exact: true })
    .click();
  await expect(text).toHaveValue("");
  await page.getByRole("button", { name: "Angre", exact: true }).click();
  await expect(text).toHaveValue(prompt);
});
