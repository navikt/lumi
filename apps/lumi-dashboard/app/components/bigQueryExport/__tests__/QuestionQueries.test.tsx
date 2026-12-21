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

function renderQuestions() {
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
          includeFreeText: false,
          runState: "IDLE",
          stopping: false,
        }}
      />
    </QueryClientProvider>,
  );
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
    fireEvent.click(await screen.findByRole("button", { name: "Prøv igjen" }));
    expect(await screen.findByText(/Ingen hele uker/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
