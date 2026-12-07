import { expect, type Page, test } from "@playwright/test";

const TO_CUSTOM = "Bytt til Custom";
const TO_DISCOVERY = "Bytt til Discovery";

const typeButton = (page: Page, type: string) =>
  page.getByRole("button", { name: `Surveytype: ${type}`, exact: true });
const typeExplanation = (page: Page, type: string) =>
  page.getByRole("dialog", { name: `Surveytype: ${type}`, exact: true });

/** Changes the type from the button beside the draft's name. */
async function changeType(page: Page, from: string, change: string) {
  await typeButton(page, from).click();
  await typeExplanation(page, from)
    .getByRole("button", { name: change, exact: true })
    .click();
  await page
    .getByRole("dialog", { name: `${change}?`, exact: true })
    .getByRole("button", { name: change, exact: true })
    .click();
  await expect(page.locator('[data-state="saved"]')).toBeVisible();
}

test("changes a Discovery draft to Custom, deletes its success question with its follow-up and can restore both", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/surveyverksted");
  await page
    .getByRole("radio", { name: /Hva kommer brukerne for å gjøre\?/ })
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

  // While the draft is Discovery, the question says why it cannot be deleted.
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
  await expect(
    editor.getByRole("heading", { name: "Fast spørsmål i Discovery" }),
  ).toBeVisible();
  await expect(
    editor.getByRole("button", { name: "Handlinger", exact: true }),
  ).toHaveCount(0);

  await changeType(page, "Discovery", TO_CUSTOM);
  await page.getByRole("button", { name: "Del med utvikler" }).click();
  const sharing = page.getByRole("dialog", { name: "Del med utvikler" });
  await expect(sharing).toContainText(
    "Surveytypen er endret fra Discovery i versjon 1 til Custom.",
  );
  await expect(
    sharing.getByRole("button", { name: "Endre survey-ID" }),
  ).toBeVisible();
  await sharing.getByRole("button", { name: "Avbryt" }).click();
  await page.reload();
  await changeType(page, "Custom", TO_DISCOVERY);
  await changeType(page, "Discovery", TO_CUSTOM);

  await success.click();
  await editor.getByRole("button", { name: "Handlinger", exact: true }).click();
  await page.getByRole("menuitem", { name: "Slett spørsmål" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Slett spørsmålet og oppfølgingsspørsmålet?",
  });
  await expect(confirmation.getByText("«Fikk du gjort det?»")).toBeVisible();
  await expect(
    confirmation.getByText("Dette oppfølgingsspørsmålet slettes også:"),
  ).toBeVisible();
  await expect(confirmation.getByRole("listitem")).toHaveText(
    "Spørsmål 3 · Hva hindret deg?",
  );
  await confirmation
    .getByRole("button", { name: "Slett spørsmålet og 1 oppfølgingsspørsmål" })
    .click();
  await expect(success).toHaveCount(0);
  await expect(blocker).toHaveCount(0);
  const back = typeExplanation(page, "Custom").getByRole("button", {
    name: TO_DISCOVERY,
  });
  await typeButton(page, "Custom").click();
  await expect(typeExplanation(page, "Custom")).toBeVisible();
  await expect(back).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Angre", exact: true }).click();
  await expect(success).toBeVisible();
  await expect(blocker).toBeVisible();
  await typeButton(page, "Custom").click();
  await expect(back).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-state="saved"]')).toBeVisible();

  await page.goto(revision);
  await page.getByText("Se TypeScript-koden", { exact: true }).click();
  await expect(exportCode).toHaveText(original);
});

test("edits the last priority question in the simple editor after changing the type", async ({
  page,
}) => {
  await page.goto("/surveyverksted");
  await page
    .getByRole("radio", { name: /Hvilke oppgaver er viktigst for brukerne\?/ })
    .check();
  await page.getByLabel("Navn på utkastet").fill("Prioritering av oppgaver");
  await page.getByRole("button", { name: "Opprett utkast" }).click();
  await page.getByText("Avanserte innstillinger", { exact: true }).click();
  await page.getByRole("button", { name: "Åpne avansert redigering" }).click();
  const prompt = await page
    .getByRole("textbox", { name: "Spørsmålstekst" })
    .inputValue();
  await changeType(page, "Task Priority", TO_CUSTOM);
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
