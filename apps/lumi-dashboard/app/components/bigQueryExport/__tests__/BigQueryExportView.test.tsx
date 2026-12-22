import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getBigQueryExport,
  runBigQueryExport,
  saveBigQueryExport,
  stopBigQueryExport,
  verifyBigQueryExport,
} from "~/server/actions/bigQueryExport";
import { fetchSurveysByAppServerFn } from "~/server/actions/fetchSurveys";
import type {
  BigQueryExportDestination,
  BigQueryExportStatus,
} from "~/types/bigQueryExport";
import { PUBLIC_DEMO_READ_ONLY_MESSAGE } from "~/utils/publicDemo";
import { BigQueryExportView } from "../BigQueryExportView";
import { formatClock } from "../format";

vi.mock("~/server/actions/bigQueryExport", () => ({
  getBigQueryExport: vi.fn(),
  verifyBigQueryExport: vi.fn(),
  saveBigQueryExport: vi.fn(),
  runBigQueryExport: vi.fn(),
  stopBigQueryExport: vi.fn(),
}));

vi.mock("~/server/actions/fetchSurveys", () => ({
  fetchSurveysByAppServerFn: vi.fn(),
}));

const team = "team-esyfo";
const project = "team-esyfo-dev-1a2b";
const base: BigQueryExportStatus = {
  team,
  available: true,
  availability: "AVAILABLE",
  location: "europe-north1",
  serviceAccount: "lumi-api@nais-dev.iam.gserviceaccount.com",
  suggestedProjectId: project,
  freeTextAvailable: true,
  freeTextEligibleSurveys: [],
  destination: null,
};
const destination: BigQueryExportDestination = {
  projectId: project,
  datasetId: "lumi",
  freeTextSurveys: [],
  createdAt: "2026-10-20T10:00:00Z",
  updatedAt: "2026-10-20T10:00:00Z",
  runState: "IDLE",
  lastRun: {
    status: "SUCCEEDED",
    startedAt: "2026-10-19T23:00:00Z",
    finishedAt: "2026-10-19T23:00:05Z",
  },
  lastSuccessAt: "2026-10-19T23:00:00Z",
  lastSuccessRows: { svar: 1284, innsendinger: 512, fritekst: null },
  nextScheduledRunAt: "2099-01-01T00:00:00Z",
  stopping: false,
};
const first = { app: "soknad", surveyId: "kvittering" };
const second = { app: "innsyn", surveyId: "kvittering" };
const withText = { ...base, freeTextEligibleSurveys: [first] };
const textLabel = "Ta med fritekst fra kvittering i soknad";
const confirmLabel =
  "Jeg bekrefter at teamets PVK dekker fritekst i BigQuery, og at jeg har sjekket hvem som har tilgang til svarverdier.";
const active: BigQueryExportStatus = { ...base, destination };

function withDestination(
  changes: Partial<BigQueryExportDestination>,
  status: Partial<BigQueryExportStatus> = {},
): BigQueryExportStatus {
  return { ...base, ...status, destination: { ...destination, ...changes } };
}

function renderView() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <BigQueryExportView team={team} />
    </QueryClientProvider>,
  );
  return { client, ...view };
}

async function checkDataset() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Sjekk tilkoblingen" }),
  );
  await screen.findByText("Datasettet er klart. Lumi kan lage tabeller i det.");
}

async function openCreate() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Opprett et nytt datasett" }),
  );
}

async function openSettings() {
  fireEvent.click(await screen.findByRole("button", { name: "Velg surveyer" }));
}

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(getBigQueryExport).mockReset();
  vi.mocked(fetchSurveysByAppServerFn).mockReset().mockResolvedValue({});
  vi.mocked(verifyBigQueryExport)
    .mockReset()
    .mockResolvedValue({
      ok: true,
      value: { ok: true, problems: [] },
    });
  vi.mocked(saveBigQueryExport).mockReset();
  vi.mocked(runBigQueryExport).mockReset();
  vi.mocked(stopBigQueryExport).mockReset();
});
afterEach(cleanup);

describe("BigQueryExportView", () => {
  it("says when the export is not turned on", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue({
      ...base,
      available: false,
      availability: "DISABLED",
    });
    renderView();
    expect(
      await screen.findByText(
        "BigQuery-eksport er ikke slått på i dette miljøet.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Start eksporten" }),
    ).toBeNull();
  });

  it("explains the pilot to teams outside it", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue({
      ...base,
      available: false,
      availability: "PILOT_ONLY",
      freeTextAvailable: false,
    });
    renderView();
    expect(
      await screen.findByText("BigQuery-eksport er i pilot"),
    ).toBeInTheDocument();
  });

  it("shows a retry when the first load fails", async () => {
    vi.mocked(getBigQueryExport)
      .mockRejectedValueOnce(new Error("nede"))
      .mockResolvedValue(active);
    renderView();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Lumi fikk ikke hentet BigQuery-eksporten for teamet.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Prøv igjen" }));
    expect(
      await screen.findByRole("heading", { name: "Tabellene er oppdatert" }),
    ).toBeInTheDocument();
  });

  it("keeps the page when a background update fails", async () => {
    vi.mocked(getBigQueryExport)
      .mockResolvedValueOnce(active)
      .mockRejectedValueOnce(new Error("nede"))
      .mockResolvedValue(active);
    const { client } = renderView();
    expect(
      await screen.findByRole("heading", { name: "Tabellene er oppdatert" }),
    ).toBeInTheDocument();

    await act(() =>
      client.refetchQueries({ queryKey: ["bigquery-export", team] }),
    );

    const warning = await screen.findByText(
      "Lumi fikk ikke oppdatert statusen.",
    );
    expect(warning.closest("[aria-live='polite']")).not.toBeNull();
    expect(
      screen.getByRole("heading", { name: "Tabellene er oppdatert" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Prøv igjen" }));
    await waitFor(() =>
      expect(
        screen.queryByText("Lumi fikk ikke oppdatert statusen."),
      ).toBeNull(),
    );
  });

  it("prefills the team project and shows SQL with Lumi's service account", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(base);
    renderView();

    expect(
      await screen.findByRole("textbox", { name: /GCP-prosjekt/ }),
    ).toHaveValue(project);
    expect(
      screen.queryByRole("button", { name: "Start eksporten" }),
    ).toBeNull();
    await openCreate();
    fireEvent.click(screen.getByRole("button", { name: "Vis SQL-en" }));
    expect(
      screen.getByRole("figure", { name: "SQL for BigQuery" }),
    ).toHaveTextContent(
      'TO "serviceAccount:lumi-api@nais-dev.iam.gserviceaccount.com";',
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Sett opp eksporten" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sjekk tilkoblingen" }),
    ).toHaveAccessibleDescription(
      /oppretter og sletter Lumi en tom testtabell/,
    );
    expect(
      screen.getByRole("link", {
        name: "Les guiden før du starter åpnes i ny fane",
      }),
    ).toHaveAttribute(
      "href",
      "https://navikt.github.io/lumi/dashboard/bigquery#ansvar",
    );
  });

  it("explains why the SQL cannot be copied before the fields are filled", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue({
      ...base,
      suggestedProjectId: null,
    });
    renderView();

    await openCreate();
    expect(
      await screen.findByRole("button", { name: "Kopier SQL" }),
    ).toBeDisabled();
    expect(
      screen.getByText(
        "Fyll inn GCP-prosjekt og datasett for å kopiere SQL-en.",
      ),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox", { name: /GCP-prosjekt/ }), {
      target: { value: project },
    });
    expect(screen.getByRole("button", { name: "Kopier SQL" })).toBeEnabled();
    expect(
      screen.queryByText(
        "Fyll inn GCP-prosjekt og datasett for å kopiere SQL-en.",
      ),
    ).toBeNull();
  });

  it("checks a field when the user leaves it and focuses the first invalid field", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue({
      ...base,
      suggestedProjectId: null,
    });
    renderView();

    const projectField = await screen.findByRole("textbox", {
      name: /GCP-prosjekt/,
    });
    expect(
      screen.queryByText(
        "Skriv ID-en til GCP-prosjektet, for eksempel team-esyfo-prod-1a2b.",
      ),
    ).toBeNull();
    fireEvent.blur(projectField);
    expect(
      screen.getByText(
        "Skriv ID-en til GCP-prosjektet, for eksempel team-esyfo-prod-1a2b.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sjekk tilkoblingen" }));
    expect(projectField).toHaveFocus();
    expect(verifyBigQueryExport).not.toHaveBeenCalled();
  });

  it("points to the service account instead of repeating setup when access is missing", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(base);
    vi.mocked(verifyBigQueryExport).mockResolvedValue({
      ok: true,
      value: { ok: false, problems: [{ code: "DATASET_ACCESS_DENIED" }] },
    });
    renderView();

    fireEvent.click(
      await screen.findByRole("button", { name: "Sjekk tilkoblingen" }),
    );

    const problem = await screen.findByText(
      "Lumi har ikke tilgang til datasettet",
    );
    expect(problem.closest("[aria-live='polite']")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Kopier SQL" })).toBeNull();
    expect(screen.getByText(base.serviceAccount as string)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /^Åpne datasettet/ }),
    ).toHaveAttribute("href", expect.stringContaining("d=lumi"));
    expect(verifyBigQueryExport).toHaveBeenCalledWith({
      data: { team, projectId: project, datasetId: "lumi" },
    });
  });

  it("offers setup SQL when the dataset is missing, then waits for an explicit start", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(base);
    vi.mocked(verifyBigQueryExport).mockResolvedValueOnce({
      ok: true,
      value: { ok: false, problems: [{ code: "DATASET_NOT_FOUND" }] },
    });
    renderView();
    fireEvent.click(
      await screen.findByRole("button", { name: "Sjekk tilkoblingen" }),
    );
    expect(
      await screen.findByText("Lumi finner ikke datasettet"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Kopier SQL" })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Start eksporten" }),
    ).toBeNull();
    await checkDataset();
    expect(
      screen.getByRole("button", { name: "Start eksporten" }),
    ).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Kopier SQL" })).toBeNull();
    expect(saveBigQueryExport).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Endre datasett" }));
    const dataset = screen.getByRole("textbox", { name: /Datasett/ });
    fireEvent.change(dataset, { target: { value: "nytt" } });
    fireEvent.change(dataset, { target: { value: "lumi" } });
    expect(
      screen.queryByRole("button", { name: "Start eksporten" }),
    ).toBeNull();
  });

  it("removes a previous success when the server rejects the start", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(base);
    vi.mocked(saveBigQueryExport).mockResolvedValue({
      ok: false,
      reason: "problems",
      problems: [{ code: "DATASET_WRONG_LOCATION", detail: "EU" }],
    });
    renderView();
    await checkDataset();
    fireEvent.click(screen.getByRole("button", { name: "Start eksporten" }));
    expect(
      await screen.findByText("Datasettet ligger i feil region"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Datasettet er klart/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Kopier SQL" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Start eksporten" }),
    ).toBeNull();
  });

  it("does not call the API with an invalid dataset name", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(base);
    renderView();

    const dataset = await screen.findByRole("textbox", { name: /Datasett/ });
    fireEvent.change(dataset, { target: { value: "lumi-data" } });
    fireEvent.click(screen.getByRole("button", { name: "Sjekk tilkoblingen" }));

    expect(
      await screen.findByText(
        "Bruk bare bokstaver, tall og understrek, høyst 100 tegn.",
      ),
    ).toBeInTheDocument();
    expect(dataset).toHaveFocus();
    expect(saveBigQueryExport).not.toHaveBeenCalled();
  });

  it("shows the demo refusal when saving in the public demo", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(base);
    vi.mocked(saveBigQueryExport).mockRejectedValue(
      new Error(PUBLIC_DEMO_READ_ONLY_MESSAGE),
    );
    renderView();
    await checkDataset();

    fireEvent.click(
      await screen.findByRole("button", { name: "Start eksporten" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Demoen lagrer ikke endringer.",
    );
  });

  it("starts with all surveys and sends only the checked app and survey pairs", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(base);
    vi.mocked(fetchSurveysByAppServerFn).mockResolvedValue({
      soknad: ["kvittering", "soknadsskjema"],
      innsyn: ["kvittering"],
    });
    vi.mocked(saveBigQueryExport).mockResolvedValue({
      ok: false,
      reason: "limit",
    });
    renderView();
    await checkDataset();
    expect(
      screen.getByRole("radio", { name: "Alle teamets surveyer" }),
    ).toBeChecked();
    expect(
      await screen.findByText(/Lumi har registrert svar fra 3 surveyer/),
    ).toBeInTheDocument();
    expect(screen.getByText(/siste 12 månedene/)).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: /Ta med fritekst/ }),
    ).toBeNull();
    const start = screen.getByRole("button", { name: "Start eksporten" });
    fireEvent.click(screen.getByRole("radio", { name: "Velg surveyer" }));
    expect(start).toBeDisabled();
    const app = within(screen.getByRole("group", { name: "soknad" }));
    fireEvent.click(app.getByRole("checkbox", { name: /Alle i soknad/ }));
    expect(app.getByRole("checkbox", { name: "kvittering" })).toBeChecked();
    expect(
      within(screen.getByRole("group", { name: "innsyn" })).getByRole(
        "checkbox",
        { name: "kvittering" },
      ),
    ).not.toBeChecked();
    fireEvent.click(app.getByRole("checkbox", { name: "soknadsskjema" }));
    expect(screen.getByText("1 survey valgt")).toBeInTheDocument();
    fireEvent.click(start);
    await waitFor(() =>
      expect(saveBigQueryExport).toHaveBeenCalledWith({
        data: {
          team,
          projectId: project,
          datasetId: "lumi",
          freeTextSurveys: [],
          freeTextInAnswers: true,
          selectedSurveys: [{ app: "soknad", surveyId: "kvittering" }],
        },
      }),
    );
  });

  it("only toggles matches when filtering a long list and keeps hidden selections", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(base);
    vi.mocked(fetchSurveysByAppServerFn).mockResolvedValue({
      app: [
        "anbefaling",
        "mottak-start",
        "mottak-slutt",
        ...Array.from({ length: 8 }, (_, index) => `felt-${index}`),
      ],
    });
    renderView();
    await checkDataset();
    fireEvent.click(screen.getByRole("radio", { name: "Velg surveyer" }));
    fireEvent.click(
      await screen.findByRole("checkbox", { name: "anbefaling" }),
    );
    const filter = screen.getByLabelText("Filtrer på app eller survey-ID");
    fireEvent.change(filter, { target: { value: "MOTTAK" } });
    expect(screen.queryByRole("checkbox", { name: "anbefaling" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Alle treff i app/ }));
    expect(
      screen.getByText("3 surveyer valgt · 1 skjult av filteret"),
    ).toBeInTheDocument();
    fireEvent.change(filter, { target: { value: "ingen treff" } });
    expect(
      screen.getByText(/Ingen treff. Prøv et annet søk/),
    ).toBeInTheDocument();
    fireEvent.change(filter, { target: { value: "" } });
    expect(screen.getByRole("checkbox", { name: "anbefaling" })).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "mottak-start" }),
    ).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "felt-0" })).not.toBeChecked();
  });

  it("opens survey settings directly and keeps changes when collapsed", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(active);
    renderView();
    const settings = within(
      await screen.findByRole("region", {
        name: "Innstillinger for BigQuery-eksporten",
      }),
    );
    const toggle = settings.getByRole("button", {
      name: "Velg surveyer",
      expanded: false,
    });
    expect(toggle).toHaveAccessibleDescription(
      /Start og stopp eksport per survey eller bytt datasett/,
    );
    expect(settings.queryByRole("radio")).toBeNull();
    toggle.focus();
    fireEvent.click(toggle);
    expect(
      settings.getByRole("button", {
        name: "Lukk innstillinger",
        expanded: true,
      }),
    ).toHaveFocus();
    const radio = settings.getByRole("radio", { name: "Velg surveyer" });
    fireEvent.click(radio);
    fireEvent.click(toggle);
    expect(settings.queryByRole("radio")).toBeNull();
    fireEvent.click(toggle);
    expect(radio).toBeChecked();
  });

  it("can pause one survey without stopping the whole export", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(active);
    vi.mocked(fetchSurveysByAppServerFn).mockResolvedValue({ app: ["a", "b"] });
    vi.mocked(saveBigQueryExport).mockResolvedValue({
      ok: false,
      reason: "limit",
    });
    renderView();
    await openSettings();
    await screen.findByText(
      /Nye og arkiverte surveyer blir med. Lumi har registrert svar fra 2 surveyer/,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Velg surveyer" }));
    const a = screen.getByRole("checkbox", { name: "a" });
    const b = screen.getByRole("checkbox", { name: "b" });
    expect(a).toBeChecked();
    expect(b).toBeChecked();
    const save = screen.getByRole("button", { name: "Lagre endringer" });
    fireEvent.click(a);
    fireEvent.click(b);
    expect(save).toBeDisabled();
    expect(screen.getByText(/Bruk «Stopp eksporten»/)).toBeInTheDocument();
    fireEvent.click(b);
    expect(
      screen.getByText(/Svar fra surveyer du fjerner/),
    ).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() =>
      expect(saveBigQueryExport).toHaveBeenCalledWith({
        data: {
          team,
          projectId: project,
          datasetId: "lumi",
          freeTextSurveys: [],
          freeTextInAnswers: true,
          selectedSurveys: [{ app: "app", surveyId: "b" }],
        },
      }),
    );
  });

  it("keeps a stored selection when survey loading fails or old IDs disappear", async () => {
    const selectedSurveys = [{ app: "app", surveyId: "gammel" }];
    vi.mocked(getBigQueryExport).mockResolvedValue(
      withDestination({ selectedSurveys, runState: "QUEUED" }),
    );
    vi.mocked(fetchSurveysByAppServerFn).mockRejectedValue(
      new Error("offline"),
    );
    vi.mocked(saveBigQueryExport).mockResolvedValue({
      ok: false,
      reason: "limit",
    });
    renderView();
    await openSettings();
    const retry = await screen.findByRole("button", {
      name: "Hent surveyene på nytt",
    });
    expect(screen.getByRole("radio", { name: "Velg surveyer" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "gammel" })).toBeChecked();
    vi.mocked(fetchSurveysByAppServerFn).mockResolvedValue({ app: ["ny"] });
    fireEvent.click(retry);
    expect(
      await screen.findByRole("checkbox", { name: "ny" }),
    ).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "gammel" })).toBeChecked();
    const save = screen.getByRole("button", { name: "Lagre endringer" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: /Datasett/ }), {
      target: { value: "lumi_ny" },
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(saveBigQueryExport).toHaveBeenCalledWith({
        data: {
          team,
          projectId: project,
          datasetId: "lumi_ny",
          freeTextSurveys: [],
          freeTextInAnswers: true,
          selectedSurveys,
        },
      }),
    );
  });

  it("only sends explicitly checked text pairs even when all surveys are exported", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue({
      ...base,
      freeTextEligibleSurveys: [first, second],
    });
    vi.mocked(fetchSurveysByAppServerFn).mockResolvedValue({
      soknad: ["kvittering", "uten-tekst"],
      innsyn: ["kvittering"],
    });
    vi.mocked(saveBigQueryExport).mockResolvedValue({
      ok: false,
      reason: "limit",
    });
    renderView();
    await checkDataset();
    const openText = screen.getByRole("button", {
      name: /Velg fritekst per survey/,
    });
    expect(openText).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(openText);
    const text = screen.getByRole("checkbox", { name: textLabel });
    const other = screen.getByRole("checkbox", {
      name: "Ta med fritekst fra kvittering i innsyn",
    });
    expect(screen.queryByRole("checkbox", { name: /uten-tekst/ })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Alle i/ })).toBeNull();
    expect(text).not.toBeChecked();
    expect(other).not.toBeChecked();
    const start = screen.getByRole("button", { name: "Start eksporten" });
    expect(start).toBeEnabled();
    fireEvent.click(text);
    const warning = screen.getByText(/Del bare et avgrenset view/);
    expect(warning.closest("[aria-live='polite']")).not.toBeNull();
    expect(
      screen.getByText(/Alle med tilgang til svarverdier/),
    ).toBeInTheDocument();
    expect(start).toBeDisabled();
    const confirm = screen.getByRole("checkbox", { name: confirmLabel });
    fireEvent.click(confirm);
    expect(start).toBeEnabled();
    fireEvent.click(other);
    expect(confirm).not.toBeChecked();
    expect(start).toBeDisabled();
    expect(screen.getByText("Fritekst fra 2 surveyer")).toBeInTheDocument();
    fireEvent.click(text);
    expect(screen.getByText("Fritekst fra 1 survey")).toBeInTheDocument();
    fireEvent.click(confirm);
    fireEvent.click(start);
    await waitFor(() =>
      expect(saveBigQueryExport).toHaveBeenCalledWith({
        data: {
          team,
          projectId: project,
          datasetId: "lumi",
          freeTextInAnswers: true,
          freeTextPvkConfirmed: true,
          freeTextSurveys: [second],
          selectedSurveys: null,
        },
      }),
    );
  });

  it("keeps explicit text choices when filtering a long list in all mode", async () => {
    const eligible = [
      first,
      ...Array.from({ length: 10 }, (_, index) => ({
        app: "innsyn",
        surveyId: `survey-${index}`,
      })),
    ];
    vi.mocked(getBigQueryExport).mockResolvedValue({
      ...base,
      freeTextEligibleSurveys: eligible,
    });
    renderView();
    await checkDataset();
    const openText = screen.getByRole("button", {
      name: /Velg fritekst per survey/,
    });
    expect(openText).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(openText);
    const text = screen.getByRole("checkbox", { name: textLabel });
    expect(text).toHaveAccessibleDescription(
      /Alle med tilgang til svarverdier/,
    );
    fireEvent.click(text);
    const filter = screen.getByLabelText("Filtrer på app eller survey-ID");
    fireEvent.change(filter, { target: { value: "innsyn" } });
    expect(screen.queryByRole("checkbox", { name: textLabel })).toBeNull();
    expect(
      screen.getByText("Fritekst fra 1 survey · 1 skjult av filteret"),
    ).toBeInTheDocument();
    fireEvent.change(filter, { target: { value: "" } });
    expect(screen.getByRole("checkbox", { name: textLabel })).toBeChecked();
  });

  it("clears text when a survey is removed and never checks text via an app toggle", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(withText);
    vi.mocked(fetchSurveysByAppServerFn).mockResolvedValue({
      soknad: ["kvittering", "uten-tekst"],
    });
    renderView();
    await checkDataset();
    fireEvent.click(screen.getByRole("radio", { name: "Velg surveyer" }));
    const all = await screen.findByRole("checkbox", { name: /Alle i soknad/ });
    expect(screen.queryByRole("checkbox", { name: textLabel })).toBeNull();
    fireEvent.click(all);
    const text = screen.getByRole("checkbox", { name: textLabel });
    expect(text).not.toBeChecked();
    expect(
      screen.queryByRole("checkbox", {
        name: /Ta med fritekst fra uten-tekst/,
      }),
    ).toBeNull();
    fireEvent.click(text);
    fireEvent.click(screen.getByRole("checkbox", { name: confirmLabel }));
    const survey = screen.getByRole("checkbox", { name: "kvittering" });
    fireEvent.click(survey);
    expect(screen.queryByRole("checkbox", { name: textLabel })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: confirmLabel })).toBeNull();
    fireEvent.click(survey);
    expect(screen.getByRole("checkbox", { name: textLabel })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: textLabel }));
    expect(
      screen.getByRole("checkbox", { name: confirmLabel }),
    ).not.toBeChecked();
    fireEvent.click(all);
    fireEvent.click(all);
    expect(screen.getByRole("checkbox", { name: textLabel })).not.toBeChecked();
    fireEvent.click(
      screen.getByRole("radio", { name: "Alle teamets surveyer" }),
    );
    expect(screen.getByRole("checkbox", { name: textLabel })).not.toBeChecked();
  });

  it("hides text controls when team permission is missing despite a list of eligible pairs", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue({
      ...withText,
      freeTextAvailable: false,
    });
    vi.mocked(saveBigQueryExport).mockResolvedValue({ ok: true, value: base });
    renderView();
    await checkDataset();
    expect(screen.queryByText(/fritekst/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start eksporten" }));
    await waitFor(() =>
      expect(saveBigQueryExport).toHaveBeenCalledWith({
        data: {
          team,
          projectId: project,
          datasetId: "lumi",
          freeTextSurveys: [],
          freeTextInAnswers: true,
          selectedSurveys: null,
        },
      }),
    );
  });

  it("moves focus to the status when the export starts", async () => {
    const started = withDestination({
      runState: "QUEUED",
      lastRun: null,
      lastSuccessAt: null,
      lastSuccessRows: null,
      nextScheduledRunAt: new Date(Date.now() + 1_000).toISOString(),
    });
    vi.mocked(getBigQueryExport)
      .mockResolvedValueOnce(base)
      .mockResolvedValue(started);
    vi.mocked(saveBigQueryExport).mockResolvedValue({
      ok: true,
      value: started,
    });
    renderView();
    await checkDataset();

    fireEvent.click(
      await screen.findByRole("button", { name: "Start eksporten" }),
    );

    const heading = await screen.findByRole("heading", {
      name: "Kjøringen starter om litt",
    });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByRole("button", { name: "SQL-eksempler" })).toBeNull();
  });

  it("shows status, counts and next steps for an active export", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(active);
    renderView();

    expect(
      await screen.findByRole("heading", { name: "Tabellene er oppdatert" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Aktiv")).toBeInTheDocument();
    expect(
      screen.getByText(/^512 innsendinger · 1\s284 svarverdier$/u),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "SQL-eksempler" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.getByRole("link", { name: /^Åpne datasettet i BigQuery/ }),
    ).toHaveAttribute("target", "_blank");
  });

  it("hides the previous result and shows the missing grant after a failed run", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(
      withDestination({
        lastRun: {
          status: "FAILED",
          startedAt: "2026-10-20T01:00:00Z",
          finishedAt: "2026-10-20T01:00:02Z",
          errorCode: "TABLE_WRITE_DENIED",
        },
      }),
    );
    renderView();

    expect(
      await screen.findByRole("heading", { name: "Siste kjøring feilet" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Lumi får ikke lage tabeller i datasettet"),
    ).toBeInTheDocument();
    expect(screen.getByText(base.serviceAccount as string)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Kopier SQL" })).toBeNull();
    expect(screen.queryByRole("button", { name: "SQL-eksempler" })).toBeNull();
  });

  it("offers a new dataset only if the previous one is missing", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(
      withDestination({
        lastRun: {
          status: "FAILED",
          startedAt: destination.createdAt,
          errorCode: "DATASET_NOT_FOUND",
        },
      }),
    );
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: "Vis SQL-en" }));
    expect(
      screen.getByRole("figure", { name: "SQL for BigQuery" }),
    ).toHaveTextContent(`CREATE SCHEMA \`${project}.lumi\``);
  });

  it("distinguishes a successful empty run from waiting for the first run", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(
      withDestination({
        lastSuccessRows: { svar: 0, innsendinger: 0 },
      }),
    );
    renderView();
    expect(
      await screen.findByRole("heading", {
        name: "Eksporten er ferdig uten innsendinger",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("0 innsendinger · 0 svarverdier"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "SQL-eksempler" })).toBeNull();
  });

  it("can stop exporting free text even if the project in Nais has changed", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(
      withDestination(
        { freeTextSurveys: [first] },
        {
          suggestedProjectId: "new-team-project",
          freeTextEligibleSurveys: [first],
        },
      ),
    );
    vi.mocked(saveBigQueryExport).mockResolvedValue({
      ok: true,
      value: active,
    });
    renderView();
    await openSettings();
    fireEvent.click(screen.getByRole("checkbox", { name: textLabel }));
    fireEvent.click(screen.getByRole("button", { name: "Lagre endringer" }));
    await waitFor(() =>
      expect(saveBigQueryExport).toHaveBeenCalledWith({
        data: {
          team,
          projectId: project,
          datasetId: "lumi",
          freeTextSurveys: [],
          freeTextInAnswers: true,
          selectedSurveys: null,
        },
      }),
    );
  });

  it("keeps the destination in this tab without restoring free text or starting a run", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.mocked(getBigQueryExport).mockResolvedValue(withText);
    const { unmount } = renderView();
    fireEvent.change(await screen.findByRole("textbox", { name: /Datasett/ }), {
      target: { value: "lumi_pilot" },
    });
    await openCreate();
    fireEvent.click(screen.getByRole("button", { name: "Vis SQL-en" }));
    const sql = screen.getByRole("figure", { name: "SQL for BigQuery" });
    expect(sql).toHaveTextContent(`CREATE SCHEMA \`${project}.lumi_pilot\``);
    fireEvent.click(screen.getByRole("button", { name: "Kopier SQL" }));
    expect(writeText).toHaveBeenCalledWith(
      sql.querySelector("code")?.textContent,
    );
    await checkDataset();
    const openText = screen.getByRole("button", {
      name: /Velg fritekst per survey/,
    });
    expect(openText).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(openText);
    fireEvent.click(screen.getByRole("checkbox", { name: textLabel }));
    unmount();
    renderView();
    expect(
      await screen.findByRole("textbox", { name: /Datasett/ }),
    ).toHaveValue("lumi_pilot");
    expect(
      screen.queryByRole("button", { name: "Start eksporten" }),
    ).toBeNull();
    expect(verifyBigQueryExport).toHaveBeenCalledTimes(1);
    await checkDataset();
    expect(screen.getByRole("checkbox", { name: textLabel })).not.toBeChecked();
    expect(saveBigQueryExport).not.toHaveBeenCalled();
  });

  it("rejects a different project before making SQL or calling the API", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(base);
    renderView();
    fireEvent.change(
      await screen.findByRole("textbox", { name: /GCP-prosjekt/ }),
      { target: { value: "another-project" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Sjekk tilkoblingen" }));
    await openCreate();
    expect(screen.getByRole("button", { name: "Kopier SQL" })).toBeDisabled();
    expect(screen.queryByRole("link", { name: /^Åpne BigQuery/ })).toBeNull();
    expect(verifyBigQueryExport).not.toHaveBeenCalled();
  });

  it("queues a run and disables the button while it is busy", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(active);
    vi.mocked(runBigQueryExport).mockResolvedValue({
      ok: true,
      value: withDestination({
        runState: "QUEUED",
        nextScheduledRunAt: new Date(Date.now() + 1_000).toISOString(),
      }),
    });
    renderView();

    fireEvent.click(
      await screen.findByRole("button", { name: "Oppdater tabellene nå" }),
    );

    await waitFor(() =>
      expect(screen.getByText("Kjøringen starter om litt")).toBeInTheDocument(),
    );
    expect(
      screen.getByRole("button", { name: "Oppdater tabellene nå" }),
    ).toBeDisabled();
  });

  it("says when a queued run waits for the previous one", async () => {
    const startsAt = new Date(Date.now() + 4 * 60_000).toISOString();
    vi.mocked(getBigQueryExport).mockResolvedValue(
      withDestination({ runState: "QUEUED", nextScheduledRunAt: startsAt }),
    );
    renderView();

    expect(
      await screen.findByRole("heading", {
        name: `Kjøringen starter rundt kl. ${formatClock(startsAt)}`,
      }),
    ).toBeInTheDocument();
  });

  it("confirms saved settings without resetting the form", async () => {
    const saved = withDestination({
      datasetId: "lumi_ny",
      runState: "QUEUED",
      nextScheduledRunAt: new Date(Date.now() + 1_000).toISOString(),
    });
    vi.mocked(getBigQueryExport)
      .mockResolvedValueOnce(active)
      .mockResolvedValue(saved);
    vi.mocked(saveBigQueryExport).mockResolvedValue({ ok: true, value: saved });
    renderView();
    await openSettings();

    fireEvent.change(screen.getByRole("textbox", { name: /Datasett/ }), {
      target: { value: "lumi_ny" },
    });
    expect(
      screen.getByText(/Når du lagrer, sletter Lumi tabellene i/),
    ).toHaveTextContent(`${project}.lumi`);
    fireEvent.click(screen.getByRole("button", { name: "Lagre endringer" }));

    const confirmation = await screen.findByText(
      "Endringene er lagret. Lumi oppdaterer tabellene i løpet av noen minutter.",
    );
    // It gets focus, which announces it, so it is not also in a live region.
    expect(confirmation.closest("[aria-live='polite']")).toBeNull();
    await waitFor(() =>
      expect(confirmation.closest("[tabindex='-1']")).toHaveFocus(),
    );
    expect(screen.getByRole("textbox", { name: /Datasett/ })).toHaveValue(
      "lumi_ny",
    );
    expect(screen.queryByText(/Når du lagrer, sletter Lumi/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Lagre endringer" }),
    ).toBeDisabled();
    expect(saveBigQueryExport).toHaveBeenCalledWith({
      data: {
        team,
        projectId: project,
        datasetId: "lumi_ny",
        freeTextSurveys: [],
        freeTextInAnswers: true,
        selectedSurveys: null,
      },
    });
  });

  it("reconfirms PVK and readers for the new dataset whenever text remains enabled", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(
      withDestination(
        { freeTextSurveys: [first] },
        { freeTextEligibleSurveys: [first] },
      ),
    );
    renderView();
    await openSettings();
    const dataset = screen.getByRole("textbox", { name: /Datasett/ });
    const save = screen.getByRole("button", { name: "Lagre endringer" });
    fireEvent.change(dataset, { target: { value: "lumi_ny" } });
    expect(save).toBeDisabled();
    const confirm = screen.getByRole("checkbox", {
      name: confirmLabel,
    });
    fireEvent.click(confirm);
    expect(save).toBeEnabled();
    fireEvent.change(dataset, { target: { value: "lumi_annet" } });
    expect(confirm).not.toBeChecked();
    expect(save).toBeDisabled();
  });

  it("clears the PVK confirmation if the settings changed during a save", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(
      withDestination(
        { freeTextSurveys: [first] },
        { freeTextEligibleSurveys: [first] },
      ),
    );
    vi.mocked(saveBigQueryExport).mockResolvedValue({
      ok: false,
      reason: "settings-changed",
    });
    renderView();
    await openSettings();
    fireEvent.change(screen.getByRole("textbox", { name: /Datasett/ }), {
      target: { value: "lumi_ny" },
    });
    const confirm = screen.getByRole("checkbox", { name: confirmLabel });
    fireEvent.click(confirm);
    const save = screen.getByRole("button", { name: "Lagre endringer" });
    fireEvent.click(save);
    expect(await screen.findByText(/Endringene ble ikke lagret/)).toBeVisible();
    expect(confirm).not.toBeChecked();
    expect(save).toBeDisabled();
    await waitFor(() => expect(getBigQueryExport).toHaveBeenCalledTimes(2));
  });

  it("explains when free text is removed from answer rows", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(
      withDestination(
        { freeTextSurveys: [first] },
        { freeTextEligibleSurveys: [first] },
      ),
    );
    renderView();
    await openSettings();

    expect(screen.queryByText(/Når du lagrer/)).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: textLabel }));

    expect(
      screen.getByText(
        "Lumi fjerner friteksten fra svarverdier for surveyene du har valgt bort ved neste vellykkede oppdatering.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Lagre endringer" }),
    ).toHaveAccessibleDescription(/fjerner friteksten fra svarverdier/);
  });

  it("marks text choices in the status list and confirms additions to an existing export", async () => {
    const selectedSurveys = [first, second];
    vi.mocked(getBigQueryExport).mockResolvedValue(
      withDestination(
        { selectedSurveys, freeTextSurveys: [first] },
        { freeTextEligibleSurveys: selectedSurveys },
      ),
    );
    renderView();
    const summary = await screen.findByRole("button", {
      name: "2 surveyer valgt",
    });
    expect(
      screen.getByText(/Siste 12 måneder · Fritekst fra 1 survey/),
    ).toBeInTheDocument();
    fireEvent.click(summary);
    expect(screen.getByText(/soknad \/ kvittering/)).toHaveTextContent(
      "Fritekst",
    );
    expect(screen.getByText(/innsyn \/ kvittering/)).not.toHaveTextContent(
      "Fritekst",
    );
    await openSettings();
    const firstText = screen.getByRole("checkbox", { name: textLabel });
    expect(firstText).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: confirmLabel })).toBeNull();
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /Ta med fritekst fra kvittering i innsyn/,
      }),
    );
    const save = screen.getByRole("button", { name: "Lagre endringer" });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: confirmLabel }));
    expect(save).toBeEnabled();
    fireEvent.click(firstText);
    expect(save).toBeDisabled();
  });

  it.each([true, false])(
    "can revoke saved text after the last text field disappears (team enabled %s)",
    async (freeTextAvailable) => {
      const closed = withDestination(
        { freeTextSurveys: [first] },
        { freeTextAvailable },
      );
      vi.mocked(getBigQueryExport).mockResolvedValue(closed);
      vi.mocked(saveBigQueryExport).mockResolvedValue({
        ok: false,
        reason: "limit",
      });
      renderView();
      await openSettings();
      expect(
        screen.queryByRole("checkbox", { name: /Ta med fritekst/ }),
      ).toBeNull();
      expect(screen.queryByRole("checkbox", { name: confirmLabel })).toBeNull();
      const save = screen.getByRole("button", { name: "Lagre endringer" });
      expect(save).toBeDisabled();
      fireEvent.change(screen.getByRole("textbox", { name: /Datasett/ }), {
        target: { value: "lumi_ny" },
      });
      expect(save).toBeDisabled();
      fireEvent.click(
        screen.getByRole("button", {
          name: "Fjern fritekst fra kvittering i soknad",
        }),
      );
      expect(
        screen.queryByRole("checkbox", { name: /Ta med fritekst/ }),
      ).toBeNull();
      expect(save).toBeEnabled();
      fireEvent.click(save);
      await waitFor(() =>
        expect(saveBigQueryExport).toHaveBeenCalledWith({
          data: {
            team,
            projectId: project,
            datasetId: "lumi_ny",
            selectedSurveys: null,
            freeTextSurveys: [],
            freeTextInAnswers: true,
          },
        }),
      );
    },
  );

  it("moves focus to the notice after the export is stopped", async () => {
    vi.mocked(getBigQueryExport)
      .mockResolvedValueOnce(active)
      .mockResolvedValue(base);
    vi.mocked(stopBigQueryExport).mockResolvedValue({
      ok: true,
      value: { tablesRemoved: true, stopping: false },
    });
    renderView();

    fireEvent.click(
      await screen.findByRole("button", { name: "Stopp eksporten" }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("checkbox", {
        name: "Ja, stopp eksporten og slett Lumis tabeller",
      }),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Stopp eksporten" }),
    );

    const notice = await screen.findByText(
      "Eksporten er stoppet, og Lumis tabeller er slettet.",
    );
    await waitFor(() =>
      expect(notice.closest("[tabindex='-1']")).toHaveFocus(),
    );
    expect(
      screen.getByRole("button", { name: "Sjekk tilkoblingen" }),
    ).toBeInTheDocument();
  });

  it("says that a stop during a run is finishing, and when it is done", async () => {
    vi.mocked(getBigQueryExport)
      .mockResolvedValueOnce(active)
      .mockResolvedValueOnce(
        withDestination({ runState: "RUNNING", stopping: true }),
      )
      .mockResolvedValue(base);
    vi.mocked(stopBigQueryExport).mockResolvedValue({
      ok: true,
      value: { tablesRemoved: false, stopping: true },
    });
    renderView();

    fireEvent.click(
      await screen.findByRole("button", { name: "Stopp eksporten" }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("checkbox", {
        name: "Ja, stopp eksporten og slett Lumis tabeller",
      }),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Stopp eksporten" }),
    );

    const stopping = await screen.findByRole("heading", {
      name: "Lumi stopper eksporten",
    });
    await waitFor(() =>
      expect(stopping.closest("[tabindex='-1']")).toHaveFocus(),
    );
    expect(
      screen.queryByRole("button", { name: "Stopp eksporten" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Oppdater tabellene nå" }),
    ).toBeNull();

    // The page polls until Lumi has finished the stop.
    const notice = await screen.findByText(
      "Eksporten er stoppet.",
      {},
      { timeout: 5_000 },
    );
    await waitFor(() =>
      expect(notice.closest("[tabindex='-1']")).toHaveFocus(),
    );
    expect(
      screen.getByRole("button", { name: "Sjekk tilkoblingen" }),
    ).toBeInTheDocument();
  }, 10_000);

  it("shows a stop that is going on without taking focus", async () => {
    vi.mocked(getBigQueryExport).mockResolvedValue(
      withDestination({ stopping: true }),
    );
    renderView();

    const stopping = await screen.findByRole("heading", {
      name: "Lumi stopper eksporten",
    });
    expect(stopping.closest("[tabindex='-1']")).not.toHaveFocus();
    expect(screen.getByText(`${project}.lumi`)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Stopp eksporten" }),
    ).toBeNull();
  });

  it("refreshes the status when a run is refused because the export is being stopped", async () => {
    vi.mocked(getBigQueryExport)
      .mockResolvedValueOnce(active)
      .mockResolvedValue(withDestination({ stopping: true }));
    vi.mocked(runBigQueryExport).mockResolvedValue({
      ok: false,
      reason: "unavailable",
    });
    renderView();

    const run = await screen.findByRole("button", {
      name: "Oppdater tabellene nå",
    });
    run.focus();
    fireEvent.click(run);

    // The button is gone with the export, so the notice takes focus.
    const heading = await screen.findByRole("heading", {
      name: "Lumi stopper eksporten",
    });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it("keeps focus when the status shows the stop before the dialog has the answer", async () => {
    let answer: (
      value: Awaited<ReturnType<typeof stopBigQueryExport>>,
    ) => void = () => {};
    vi.mocked(getBigQueryExport)
      .mockResolvedValueOnce(withDestination({ runState: "RUNNING" }))
      .mockResolvedValue(
        withDestination({ runState: "RUNNING", stopping: true }),
      );
    vi.mocked(stopBigQueryExport).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { client } = renderView();
    // Aksel's dialog polyfill, which only jsdom gets, keeps focus for a dialog
    // that was removed while open. The test checks that the notice asks for
    // focus, and the e2e test checks the focus in a browser.
    const focus = vi.spyOn(HTMLElement.prototype, "focus");

    fireEvent.click(
      await screen.findByRole("button", { name: "Stopp eksporten" }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("checkbox", {
        name: "Ja, stopp eksporten og slett Lumis tabeller",
      }),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Stopp eksporten" }),
    );
    // A poll lands while the stop request is still going on.
    await act(() =>
      client.invalidateQueries({ queryKey: ["bigquery-export", team] }),
    );

    const heading = await screen.findByRole("heading", {
      name: "Lumi stopper eksporten",
    });
    await waitFor(() => expect(focus.mock.contexts).toContain(heading));
    focus.mockClear();
    await act(async () =>
      answer({ ok: true, value: { tablesRemoved: false, stopping: true } }),
    );
    await waitFor(() => expect(focus.mock.contexts).toContain(heading));
    focus.mockRestore();
  });

  it("reads out a stop Lumi finished later when focus is somewhere else", async () => {
    vi.mocked(getBigQueryExport)
      .mockResolvedValueOnce(withDestination({ stopping: true }))
      .mockResolvedValue(base);
    const { client } = renderView();
    await screen.findByRole("heading", { name: "Lumi stopper eksporten" });
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    elsewhere.focus();

    await act(() =>
      client.invalidateQueries({ queryKey: ["bigquery-export", team] }),
    );

    // The status region is always in the page, so wait for its text.
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Eksporten er stoppet.",
      ),
    );
    expect(elsewhere).toHaveFocus();
    elsewhere.remove();
  });

  it("says the export is stopped when someone else stopped it first", async () => {
    vi.mocked(getBigQueryExport)
      .mockResolvedValueOnce(active)
      .mockResolvedValue(base);
    vi.mocked(stopBigQueryExport).mockResolvedValue({
      ok: false,
      reason: "not-configured",
    });
    renderView();

    fireEvent.click(
      await screen.findByRole("button", { name: "Stopp eksporten" }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("checkbox", {
        name: "Ja, stopp eksporten og slett Lumis tabeller",
      }),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Stopp eksporten" }),
    );

    const notice = await screen.findByText("Eksporten er stoppet.");
    await waitFor(() =>
      expect(notice.closest("[tabindex='-1']")).toHaveFocus(),
    );
  });
});
