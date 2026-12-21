import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchQuestionTrendServerFn } from "~/server/actions/fetchQuestionTrend";
import { fetchExportQuestions } from "~/server/actions/fetchStats";
import { fetchSurveysByAppServerFn } from "~/server/actions/fetchSurveys";
import type { QuestionTrendResponse } from "~/types/api";
import type { BigQueryExportDestination } from "~/types/bigQueryExport";
import { QuestionQueries } from "../QuestionQueries";

vi.mock("~/server/actions/fetchSurveys", () => ({
  fetchSurveysByAppServerFn: vi.fn(),
}));
vi.mock("~/server/actions/fetchStats", () => ({
  fetchExportQuestions: vi.fn(),
}));
vi.mock("~/server/actions/fetchQuestionTrend", () => ({
  fetchQuestionTrendServerFn: vi.fn(),
}));

const rating = {
  fieldId: "opplevelse",
  fieldType: "RATING",
  label: "Vurdering",
} as const;
const trend: QuestionTrendResponse = {
  ...rating,
  interval: "week",
  privacyThreshold: 1,
  options: [],
  buckets: [
    {
      startDate: "2026-10-12",
      responseCount: 2,
      masked: false,
      distribution: {},
      ratingDistribution: { 3: 2 },
    },
    {
      startDate: "2026-10-19",
      responseCount: 5,
      masked: false,
      distribution: {},
      ratingDistribution: { 5: 4, 2: 1 },
    },
  ],
};

function renderQuestions(
  overrides: Partial<BigQueryExportDestination> = {},
  open = true,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // Monday in Oslo just after the switch to winter time, still Sunday in UTC.
  const exportedAt = "2026-10-25T23:30:00Z";
  render(
    <QueryClientProvider client={client}>
      <QuestionQueries
        team="team-esyfo"
        destination={{
          projectId: "team-esyfo-dev-1a2b",
          datasetId: "lumi",
          createdAt: exportedAt,
          updatedAt: exportedAt,
          lastSuccessAt: exportedAt,
          freeTextSurveys: [],
          runState: "IDLE",
          stopping: false,
          ...overrides,
        }}
      />
    </QueryClientProvider>,
  );
  if (open)
    fireEvent.click(screen.getByRole("button", { name: "SQL-eksempler" }));
}

beforeEach(() => {
  vi.mocked(fetchSurveysByAppServerFn).mockResolvedValue({
    "bro-frontend": ["kartlegging"],
  });
  vi.mocked(fetchExportQuestions).mockResolvedValue([rating]);
  vi.mocked(fetchQuestionTrendServerFn).mockResolvedValue(trend);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("QuestionQueries", () => {
  it("only loads questions and weekly results when the team opens the examples", async () => {
    renderQuestions({}, false);
    const examples = screen.getByRole("button", { name: "SQL-eksempler" });
    expect(examples).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(fetchSurveysByAppServerFn).not.toHaveBeenCalled();
    expect(fetchExportQuestions).not.toHaveBeenCalled();
    expect(fetchQuestionTrendServerFn).not.toHaveBeenCalled();
    fireEvent.click(examples);
    expect(
      await screen.findByRole("heading", { name: "Sammenlign med Lumi" }),
    ).toBeInTheDocument();
    fireEvent.click(examples);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("offers the full response for a text-only survey without exposing text", async () => {
    vi.mocked(fetchExportQuestions).mockResolvedValue([]);
    renderQuestions({ selectedSurveys: null });
    expect(
      await screen.findByText(/Fant ingen vurderings-/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Vis hele besvarelsen" }),
    );
    expect(
      screen.getByRole("button", { name: "Kopier spørring for besvarelsen" }),
    ).toBeEnabled();
    fireEvent.click(
      screen.getByRole("button", { name: "Vis spørringen for besvarelsen" }),
    );
    const sql = screen.getByRole("figure", {
      name: "Spørring for besvarelsen",
    });
    expect(sql).toHaveTextContent("WHEN 'TEXT' THEN NULL");
    expect(sql).not.toHaveTextContent("fritekst");
    expect(sql).toHaveTextContent("ORDER BY svar_nr");
    expect(
      screen.queryByRole("button", { name: "Lag et view for deling" }),
    ).toBeNull();
    expect(fetchQuestionTrendServerFn).not.toHaveBeenCalled();
  });

  it("uses only exported app and survey pairs, clearing the local ID when changing survey", async () => {
    const selectedSurveys = [
      { app: "bro-frontend", surveyId: "soknad" },
      { app: "bro-frontend", surveyId: "kvittering" },
      { app: "annet", surveyId: "kartlegging" },
    ];
    renderQuestions({
      selectedSurveys,
      freeTextSurveys: selectedSurveys.slice(0, 1),
    });
    fireEvent.change(screen.getByRole("combobox", { name: "App" }), {
      target: { value: "bro-frontend" },
    });
    const survey = screen.getByRole("combobox", { name: "Survey" });
    expect(
      within(survey).queryByRole("option", { name: "kartlegging" }),
    ).toBeNull();
    fireEvent.change(survey, { target: { value: "soknad" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Vis hele besvarelsen" }),
    );
    const input = screen.getByRole("textbox", { name: /Innsendings-ID/ });
    fireEvent.change(input, { target: { value: "ukjent" } });
    expect(screen.getByText(/Bruk 32 tegn/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Kopier spørring for besvarelsen" }),
    ).toBeNull();
    const id = "ab12".repeat(8);
    fireEvent.change(input, { target: { value: ` ${id} ` } });
    fireEvent.click(
      screen.getByRole("button", { name: "Vis spørringen for besvarelsen" }),
    );
    const sql = screen.getByRole("figure", {
      name: "Spørring for besvarelsen",
    });
    expect(sql).toHaveTextContent("WHEN 'TEXT' THEN fritekst");
    expect(sql).toHaveTextContent(`innsending_id = '${id}'`);
    expect(sql).toHaveTextContent("survey_id = 'soknad'");
    fireEvent.change(survey, { target: { value: "kvittering" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Vis hele besvarelsen" }),
    );
    expect(screen.getByText(/Fritekstsvar vises som NULL/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Innsendings-ID/ })).toHaveValue(
      "",
    );
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(fetchExportQuestions).toHaveBeenLastCalledWith({
      data: { team: "team-esyfo", app: "bro-frontend", surveyId: "kvittering" },
    });
    expect(fetchSurveysByAppServerFn).not.toHaveBeenCalled();
  });

  it("does not broaden an empty scope to all surveys", () => {
    renderQuestions({ selectedSurveys: [] });
    expect(screen.getByText(/Fant ingen surveyer/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Vis hele besvarelsen" }),
    ).toBeNull();
    expect(fetchExportQuestions).not.toHaveBeenCalled();
    expect(fetchSurveysByAppServerFn).not.toHaveBeenCalled();
  });

  it("explains unsupported IDs once without offering unusable queries", () => {
    renderQuestions({ selectedSurveys: [{ app: "app", surveyId: "a'b" }] });
    expect(screen.getByText(/Lumi kan ikke lage SQL/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Vis hele besvarelsen" }),
    ).toBeNull();
    expect(fetchExportQuestions).not.toHaveBeenCalled();
  });

  it("prefills single choices and compares the last complete Oslo week with answers", async () => {
    renderQuestions();
    const table = await screen.findByRole("table");
    expect(fetchQuestionTrendServerFn).toHaveBeenCalledWith({
      data: {
        team: "team-esyfo",
        app: "bro-frontend",
        surveyId: "kartlegging",
        fieldId: rating.fieldId,
        interval: "week",
        includeArchived: "true",
        fromDate: "2025-10-27",
        toDate: "2026-10-25",
      },
    });
    expect(
      screen.getByRole("heading", { name: /2026-10-19/ }),
    ).toBeInTheDocument();
    expect(
      within(table)
        .getAllByRole("row")
        .map((row) => row.textContent),
    ).toEqual(["rating_verdiantall", "21", "54"]);
    expect(
      screen.queryByRole("link", { name: /Datamarkedsplassen/ }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Vis spørringen" }));
    expect(
      screen.getByRole("figure", { name: "Spørring for uketall" }),
    ).toHaveTextContent("AND sporsmal_id = 'opplevelse'");
  });

  it("matches the order and rows of the multi-choice query, not the number of submissions", async () => {
    const fieldType = "MULTI_CHOICE";
    vi.mocked(fetchExportQuestions).mockResolvedValue([
      { ...rating, fieldType },
    ]);
    vi.mocked(fetchQuestionTrendServerFn).mockResolvedValue({
      ...trend,
      fieldType,
      buckets: [
        {
          startDate: "2026-10-19",
          responseCount: 2,
          masked: false,
          distribution: {
            b: { count: 1, percentage: 50 },
            c: { count: 0, percentage: 0 },
            a: { count: 2, percentage: 100 },
          },
        },
      ],
    });
    renderQuestions();
    const table = await screen.findByRole("table");
    expect(
      within(table)
        .getAllByRole("row")
        .map((row) => row.textContent),
    ).toEqual(["valg_idantall", "a2", "b1"]);
    expect(screen.getByText(/hvert valgte alternativ/)).toBeInTheDocument();
  });

  it("keeps the query available when the comparison cannot be loaded", async () => {
    vi.mocked(fetchQuestionTrendServerFn).mockRejectedValue(
      new Error("offline"),
    );
    renderQuestions();
    expect(
      await screen.findByText(/kunne ikke hente uketallene/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Kopier spørring for uketall" }),
    ).toBeEnabled();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("does not treat suppressed values as zero or show counts from another week", async () => {
    vi.mocked(fetchQuestionTrendServerFn).mockResolvedValue({
      ...trend,
      buckets: [
        trend.buckets[0],
        { startDate: "2026-10-19", masked: true, distribution: {} },
      ],
    });
    renderQuestions();
    expect(
      await screen.findByText(/kan ikke vise fordelingen/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("offers retry and distinguishes an empty period from a failed request", async () => {
    vi.mocked(fetchExportQuestions).mockRejectedValueOnce(new Error("offline"));
    vi.mocked(fetchQuestionTrendServerFn).mockResolvedValue({
      ...trend,
      buckets: [],
    });
    renderQuestions();
    expect(
      await screen.findByRole("button", { name: "Vis hele besvarelsen" }),
    ).toBeEnabled();
    fireEvent.click(await screen.findByRole("button", { name: "Prøv igjen" }));
    expect(await screen.findByText(/Ingen hele uker/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
