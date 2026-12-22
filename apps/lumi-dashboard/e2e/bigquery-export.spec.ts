import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const pvkLabel = /PVK dekker fritekst i BigQuery.*tilgang til svarverdier/;

async function expectAccessibleAtBothWidths(page: Page) {
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    // A click leaves the pointer on the button, and the hover colour of Aksel's
    // secondary button is just below 4.5:1. The check is about resting states.
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(viewport.width);
    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("sets up, changes, runs and stops a BigQuery export from the export page", async ({
  page,
}) => {
  // One flow through setup, a run, a settings change and a stop, with axe
  // at two widths along the way.
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/export?team=team-esyfo");
  await page.getByRole("link", { name: "Gå til BigQuery-eksport" }).click();
  await expect(page).toHaveURL(/\/bigquery\?team=team-esyfo/);
  await expect(
    page.getByRole("heading", { name: "BigQuery-eksport", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Sett opp eksporten", level: 2 }),
  ).toBeVisible();

  const project = page.getByRole("textbox", { name: /GCP-prosjekt/ });
  await expect(project).toHaveValue("team-esyfo-dev-1a2b");
  const check = page.getByRole("button", { name: "Sjekk tilkoblingen" });
  const start = page.getByRole("button", { name: "Start eksporten" });
  await expect(start).toHaveCount(0);
  await expect(check).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(check).toBeInViewport();
  await page.getByRole("button", { name: "Opprett et nytt datasett" }).click();
  await page.getByRole("button", { name: "Vis SQL-en" }).click();
  await expect(
    page.getByRole("figure", { name: "SQL for BigQuery" }),
  ).toContainText("labels = [('lumi-team', 'team-esyfo')]");
  await expectAccessibleAtBothWidths(page);

  const dataset = page.getByRole("textbox", { name: /Datasett/ });
  await dataset.fill("mangler_datasett");
  await page.reload();
  await expect(dataset).toHaveValue("mangler_datasett");
  await check.click();
  await expect(page.getByText("Lumi finner ikke datasettet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Kopier SQL" })).toBeVisible();
  await expect(start).toHaveCount(0);

  await dataset.fill("mangler_tilgang");
  await page.getByRole("button", { name: "Sjekk tilkoblingen" }).click();
  await expect(
    page.getByText("Lumi har ikke tilgang til datasettet"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Kopier SQL" })).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: /^Åpne datasettet/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Kopier tjenestekontoen" }),
  ).toBeVisible();
  await expectAccessibleAtBothWidths(page);

  await dataset.fill("lumi");
  await check.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByText("Datasettet er klart. Lumi kan lage tabeller i det."),
  ).toBeVisible();
  await expect(page.locator(":focus")).toContainText("Datasettet er klart.");
  await expect(
    page.getByText("team-esyfo-dev-1a2b.lumi", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Endre datasett" }).click();
  await expect(dataset).toBeFocused();
  await expect(dataset).toHaveValue("lumi");
  await expect(start).toHaveCount(0);
  await check.click();

  const chooseText = page.getByRole("button", {
    name: /Velg fritekst per survey/,
  });
  await expect(chooseText).toHaveAttribute("aria-expanded", "false");
  await expect(start).toBeEnabled();
  await chooseText.click();
  const freeText = page.getByRole("checkbox", {
    name: "Ta med fritekst fra survey-vurdering i syfo-oppfolgingsplan-frontend",
  });
  await expect(
    page.getByRole("checkbox", {
      name: /Ta med fritekst fra survey-shared-apps/,
    }),
  ).toHaveCount(0);
  await expect(freeText).not.toBeChecked();
  await freeText.check();
  const confirmText = page.getByRole("checkbox", { name: pvkLabel });
  await expect(start).toBeDisabled();
  await confirmText.check();
  await expect(start).toBeEnabled();
  await freeText.uncheck();
  await expect(confirmText).toHaveCount(0);
  await expectAccessibleAtBothWidths(page);

  await page.getByRole("button", { name: "Start eksporten" }).click();
  await expect(page.getByText("Tabellene er oppdatert")).toBeVisible({
    timeout: 15_000,
  });
  const examples = page.getByRole("button", { name: "SQL-eksempler" });
  await expect(examples).toHaveAttribute("aria-expanded", "false");
  await expect(
    page.getByRole("button", { name: "Velg surveyer", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "App", exact: true }),
  ).toHaveCount(0);
  await expectAccessibleAtBothWidths(page);
  await examples.click();
  await expect(page.getByText("Aktiv", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Åpne Datamarkedsplassen/ }),
  ).toHaveCount(0);
  const app = page.getByRole("combobox", { name: "App", exact: true });
  await app.selectOption("dialogmote-frontend");
  const survey = page.getByRole("combobox", { name: "Survey", exact: true });
  await survey.selectOption("survey-top-tasks");
  const showSubmission = page.getByRole("button", {
    name: "Vis hele besvarelsen",
  });
  await showSubmission.click();
  await page
    .getByRole("button", { name: "Vis spørringen for besvarelsen" })
    .click();
  const submission = page.getByRole("figure", {
    name: "Spørring for besvarelsen",
  });
  await expect(submission).toContainText(
    "team-esyfo-dev-1a2b.lumi.svarverdier",
  );
  await expect(submission).toContainText("svar_nr");
  await expect(submission).toContainText("valg_nr");
  await showSubmission.click();
  const question = page.getByRole("combobox", { name: "Spørsmål" });
  await question.selectOption("task");
  await expect(
    page.getByRole("table", { name: "Antall i Lumi per svarverdi" }),
  ).toContainText("valg_id");
  await page.getByRole("button", { name: "Vis spørringen" }).click();
  await expect(
    page.getByRole("figure", { name: "Spørring for uketall" }),
  ).toContainText("ISOWEEK");
  await page.getByRole("button", { name: "Lag et view for deling" }).click();
  await page.getByRole("textbox", { name: "Navn på viewet" }).fill("uketall");
  await page.getByRole("button", { name: "Vis SQL for viewet" }).click();
  await expect(
    page.getByRole("link", { name: /Åpne Datamarkedsplassen/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("figure", { name: "SQL for viewet" }),
  ).toContainText("CREATE VIEW `team-esyfo-dev-1a2b.lumi.uketall`");

  await expect(
    page.getByRole("link", { name: /^Åpne datasettet i BigQuery/ }),
  ).toHaveAttribute("target", "_blank");
  await expectAccessibleAtBothWidths(page);

  await question.selectOption("success");
  await page.getByRole("button", { name: "Vis spørringen" }).click();
  await expect(
    page.getByRole("figure", { name: "Spørring for uketall" }),
  ).toContainText("sporsmal_id = 'success'");
  await expect(
    page.getByRole("figure", { name: "SQL for viewet" }),
  ).toHaveCount(0);
  await app.selectOption("nav-no-frontend");
  await expect(
    page.getByRole("figure", { name: "Spørring for uketall" }),
  ).toHaveCount(0);
  await expect(survey).not.toHaveValue("survey-top-tasks");

  await page.reload();
  await expect(page.getByText("Tabellene er oppdatert")).toBeVisible();

  const settings = page.getByRole("region", {
    name: "Innstillinger for BigQuery-eksporten",
  });
  await settings
    .getByRole("button", { name: "Velg surveyer", exact: true })
    .click();
  await settings.getByRole("textbox", { name: /Datasett/ }).fill("lumi_ny");
  await expect(
    settings.getByText(
      /Når du lagrer, sletter Lumi tabellene i team-esyfo-dev-1a2b\.lumi\./,
    ),
  ).toBeVisible();
  await settings.getByRole("button", { name: "Lagre endringer" }).click();
  await expect(
    settings.getByText(
      "Endringene er lagret. Lumi oppdaterer tabellene i løpet av noen minutter.",
    ),
  ).toBeVisible();
  // The previous run started a moment ago, so the new one waits its turn.
  await expect(
    page.getByRole("heading", {
      name: /^Kjøringen starter rundt kl\. \d{2}:\d{2}$/,
    }),
  ).toBeVisible();
  await expectAccessibleAtBothWidths(page);

  await page.getByRole("button", { name: "Stopp eksporten" }).click();
  const dialog = page.getByRole("dialog", { name: "Stopp BigQuery-eksporten" });
  await expect(
    dialog.getByRole("button", { name: "Stopp eksporten" }),
  ).toBeDisabled();
  await dialog
    .getByRole("checkbox", {
      name: "Ja, stopp eksporten og slett Lumis tabeller",
    })
    .check();
  await dialog.getByRole("button", { name: "Stopp eksporten" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByText("Eksporten er stoppet, og Lumis tabeller er slettet."),
  ).toBeVisible();
  await expect(page.locator(":focus")).toContainText("Eksporten er stoppet");
  await expect(
    page.getByRole("button", { name: "Sjekk tilkoblingen" }),
  ).toBeVisible();

  expect(errors).toEqual([]);
});

test("keeps the selected surveys when editing an active export", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("/bigquery?team=team-esyfo");
  await page.getByRole("button", { name: "Sjekk tilkoblingen" }).click();
  await page.getByRole("radio", { name: "Velg surveyer" }).check();
  const start = page.getByRole("button", { name: "Start eksporten" });
  await expect(start).toBeDisabled();
  const app = page.getByRole("group", {
    name: "dialogmote-frontend",
    exact: true,
  });
  const tasks = app.getByRole("checkbox", {
    name: "survey-top-tasks",
    exact: true,
  });
  await tasks.check();
  await expectAccessibleAtBothWidths(page);
  await start.click();
  await expect(page.getByText("Tabellene er oppdatert")).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    page.getByRole("button", { name: "1 survey valgt" }),
  ).toBeVisible();
  const settings = page.getByRole("region", {
    name: "Innstillinger for BigQuery-eksporten",
  });
  await settings
    .getByRole("button", { name: "Velg surveyer", exact: true })
    .click();
  await expect(tasks).toBeChecked();
  const save = settings.getByRole("button", { name: "Lagre endringer" });
  await tasks.uncheck();
  await expect(save).toBeDisabled();
  await expect(settings.getByText(/Bruk «Stopp eksporten»/)).toBeVisible();
  const group = settings.getByRole("group", {
    name: "syfo-oppfolgingsplan-frontend",
    exact: true,
  });
  const other = group.getByRole("checkbox", {
    name: "survey-vurdering",
    exact: true,
  });
  const text = group.getByRole("checkbox", {
    name: /Ta med fritekst fra survey-vurdering/,
  });
  const noText = group.getByRole("checkbox", {
    name: "survey-shared-apps",
    exact: true,
  });
  await noText.check();
  await expect(
    group.getByRole("checkbox", {
      name: /Ta med fritekst fra survey-shared-apps/,
    }),
  ).toHaveCount(0);
  await other.check();
  await text.check();
  await expect(save).toBeDisabled();
  await other.uncheck();
  await other.check();
  await expect(text).not.toBeChecked();
  await text.check();
  const confirmText = settings.getByRole("checkbox", { name: pvkLabel });
  await confirmText.check();
  await expect(save).toBeEnabled();
  await group
    .getByRole("checkbox", { name: "survey-redaction", exact: true })
    .check();
  await expect(confirmText).toBeChecked();
  const secondText = group.getByRole("checkbox", {
    name: /Ta med fritekst fra survey-redaction/,
  });
  await secondText.check();
  await expect(confirmText).toHaveCount(1);
  await expect(confirmText).not.toBeChecked();
  await expect(save).toBeDisabled();
  await confirmText.check();
  await expectAccessibleAtBothWidths(page);
  await save.click();
  await expect(settings.getByText(/Endringene er lagret/)).toBeVisible();
  await page.reload();
  await settings
    .getByRole("button", { name: "Velg surveyer", exact: true })
    .click();
  await expect(tasks).not.toBeChecked();
  await expect(other).toBeChecked();
  await expect(noText).toBeChecked();
  await expect(text).toBeChecked();
  await expect(secondText).toBeChecked();
  await expect(confirmText).toHaveCount(0);
  await secondText.uncheck();
  await expect(confirmText).toHaveCount(0);
  await expect(save).toBeEnabled();
  await save.click();
  await expect(settings.getByText(/Endringene er lagret/)).toBeVisible();

  await page.getByRole("button", { name: "Stopp eksporten" }).click();
  const dialog = page.getByRole("dialog", { name: "Stopp BigQuery-eksporten" });
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Stopp eksporten" }).click();
  await expect(
    page.getByRole("button", { name: "Sjekk tilkoblingen" }),
  ).toBeVisible();
});

test("hides free text when closed for the team", async ({ page }) => {
  const closed = {
    team: "team-esyfo",
    available: true,
    availability: "AVAILABLE",
    location: "europe-north1",
    serviceAccount:
      "lumi-api-team-esyfo-1a2b3c4d@nais-dev-2e7b.iam.gserviceaccount.com",
    suggestedProjectId: "team-esyfo-dev-1a2b",
    freeTextAvailable: false,
    freeTextEligibleSurveys: [],
    destination: null,
  };
  // The mock opens free text for team-esyfo, so replace only its status.
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (
      request.method() !== "GET" ||
      !["fetch", "xhr"].includes(request.resourceType())
    ) {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.text();
    if (!body.includes("freeTextAvailable")) {
      await route.fulfill({ response });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ result: closed, context: {} }),
    });
  });

  await page.goto("/bigquery?team=team-esyfo");
  await page.getByRole("button", { name: "Sjekk tilkoblingen" }).click();
  await expect(
    page.getByRole("button", { name: "Start eksporten" }),
  ).toBeEnabled();
  await expect(page.getByRole("checkbox", { name: /fritekst/i })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: /Velg fritekst per survey/ }),
  ).toHaveCount(0);
  await expectAccessibleAtBothWidths(page);
});

test("shows a stop that waits for a run, and says when it is done", async ({
  page,
}) => {
  const destination = {
    projectId: "team-esyfo-dev-1a2b",
    datasetId: "lumi",
    freeTextSurveys: [],
    createdAt: "2026-10-20T10:00:00Z",
    updatedAt: "2026-10-20T10:00:00Z",
    runState: "RUNNING",
    lastRun: { status: "RUNNING", startedAt: "2026-10-20T10:00:00Z" },
    stopping: true,
  };
  let stopping = true;
  // Lumi finishes the stop when the run is done, so the page polls until the
  // export is gone.
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (
      request.method() !== "GET" ||
      !["fetch", "xhr"].includes(request.resourceType())
    ) {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.text();
    if (!body.includes("freeTextAvailable")) {
      await route.fulfill({ response });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        result: {
          team: "team-esyfo",
          available: true,
          availability: "AVAILABLE",
          location: "europe-north1",
          serviceAccount:
            "lumi-api-team-esyfo-1a2b3c4d@nais-dev-2e7b.iam.gserviceaccount.com",
          suggestedProjectId: "team-esyfo-dev-1a2b",
          freeTextAvailable: true,
          freeTextEligibleSurveys: [],
          destination: stopping ? destination : null,
        },
        context: {},
      }),
    });
  });

  await page.goto("/bigquery?team=team-esyfo");
  await expect(
    page.getByRole("heading", { name: "Lumi stopper eksporten", level: 2 }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Stopp eksporten" }),
  ).toHaveCount(0);
  await expectAccessibleAtBothWidths(page);

  stopping = false;
  // The notice, after the hidden status line that may read it out.
  await expect(
    page.getByText("Eksporten er stoppet.", { exact: true }).last(),
  ).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByRole("button", { name: "Sjekk tilkoblingen" }),
  ).toBeVisible();
  await expectAccessibleAtBothWidths(page);
});

test("keeps focus when a poll shows the stop before the stop request answers", async ({
  page,
}) => {
  const destination = {
    projectId: "team-esyfo-dev-1a2b",
    datasetId: "lumi",
    freeTextSurveys: [],
    createdAt: "2026-10-20T10:00:00Z",
    updatedAt: "2026-10-20T10:00:00Z",
    runState: "RUNNING",
    lastRun: { status: "RUNNING", startedAt: "2026-10-20T10:00:00Z" },
  };
  let stage: "running" | "stopping" | "stopped" = "running";
  let stopRequested = false;
  let answerStop: () => void = () => {};
  const stopAnswered = new Promise<void>((resolve) => {
    answerStop = resolve;
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (!["fetch", "xhr"].includes(request.resourceType())) {
      await route.continue();
      return;
    }
    // The stop request waits, like one that waits for BigQuery.
    if (request.method() === "POST" && stopRequested) {
      stopRequested = false;
      await stopAnswered;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          result: { ok: true, value: { tablesRemoved: false, stopping: true } },
          context: {},
        }),
      });
      return;
    }
    if (request.method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.text();
    if (!body.includes("freeTextAvailable")) {
      await route.fulfill({ response });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        result: {
          team: "team-esyfo",
          available: true,
          availability: "AVAILABLE",
          location: "europe-north1",
          serviceAccount:
            "lumi-api-team-esyfo-1a2b3c4d@nais-dev-2e7b.iam.gserviceaccount.com",
          suggestedProjectId: "team-esyfo-dev-1a2b",
          freeTextAvailable: true,
          freeTextEligibleSurveys: [],
          destination:
            stage === "stopped"
              ? null
              : { ...destination, stopping: stage === "stopping" },
        },
        context: {},
      }),
    });
  });

  await page.goto("/bigquery?team=team-esyfo");
  await page.getByRole("button", { name: "Stopp eksporten" }).click();
  const dialog = page.getByRole("dialog", { name: "Stopp BigQuery-eksporten" });
  await dialog
    .getByRole("checkbox", {
      name: "Ja, stopp eksporten og slett Lumis tabeller",
    })
    .check();
  stopRequested = true;
  await dialog.getByRole("button", { name: "Stopp eksporten" }).click();
  stage = "stopping";

  // The page polls while the run is going on, and the poll shows the stop
  // before the stop request has answered.
  const heading = page.getByRole("heading", {
    name: "Lumi stopper eksporten",
    level: 2,
  });
  await expect(heading).toBeFocused({ timeout: 10_000 });
  answerStop();
  await expect(heading).toBeFocused();

  stage = "stopped";
  await expect(page.locator(":focus")).toContainText("Eksporten er stoppet.", {
    timeout: 10_000,
  });
  // The page scrolls again after the dialog was removed while it was open.
  expect(
    await page.evaluate(() => getComputedStyle(document.body).overflowY),
  ).not.toBe("hidden");
});

test("keeps teams outside the pilot out and explains why", async ({ page }) => {
  await page.goto("/bigquery?team=team-ny");
  await expect(
    page.getByRole("heading", { name: "BigQuery-eksport er i pilot" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start eksporten" }),
  ).toHaveCount(0);
});
