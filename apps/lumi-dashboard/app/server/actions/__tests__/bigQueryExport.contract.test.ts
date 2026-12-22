import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BigQueryExportSaveSchema,
  BigQuerySurveySelectionSchema,
} from "~/types/bigQueryExport";
import {
  getBigQueryExport,
  runBigQueryExport,
  saveBigQueryExport,
  stopBigQueryExport,
  verifyBigQueryExport,
} from "../bigQueryExport";

const doubles = vi.hoisted(() => ({
  request: vi.fn(),
  context: { backendUrl: "https://backend.example", oboToken: "delegated" },
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: () => ({
        handler:
          (
            handler: (input: {
              data: unknown;
              context: typeof doubles.context;
            }) => Promise<unknown>,
          ) =>
          (input: { data: unknown }) =>
            handler({ ...input, context: doubles.context }),
      }),
    }),
  }),
}));
vi.mock("~/server/middleware/auth", () => ({ authMiddleware: {} }));
vi.mock("~/server/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/server/utils")>()),
  isMockMode: () => false,
}));
vi.mock("~/server/bigQueryExportApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/server/bigQueryExportApi")>()),
  bigQueryExportRequest: doubles.request,
}));

const status = {
  team: "team-test",
  available: true,
  availability: "AVAILABLE",
  location: "europe-north1",
  serviceAccount: "lumi-api@nais-dev.iam.gserviceaccount.com",
  suggestedProjectId: "team-test-dev-1234",
  freeTextAvailable: false,
  destination: null,
};

beforeEach(() => doubles.request.mockReset());

describe("BigQuery export server action contracts", () => {
  it("reads the status for the requested team and rejects another team", async () => {
    doubles.request.mockResolvedValueOnce(Response.json(status));
    await expect(
      getBigQueryExport({ data: { team: "team-test" } }),
    ).resolves.toMatchObject({ availability: "AVAILABLE" });
    expect(doubles.request).toHaveBeenCalledWith(
      doubles.context,
      "team-test",
      "",
    );

    doubles.request.mockResolvedValueOnce(
      Response.json({ ...status, team: "another-team" }),
    );
    await expect(
      getBigQueryExport({ data: { team: "team-test" } }),
    ).rejects.toThrow("Uventet svar");
  });

  it("treats a status without freeTextAvailable as closed for free text", async () => {
    const withoutFreeText = Object.fromEntries(
      Object.entries(status).filter(([key]) => key !== "freeTextAvailable"),
    );
    doubles.request.mockResolvedValueOnce(Response.json(withoutFreeText));
    await expect(
      getBigQueryExport({ data: { team: "team-test" } }),
    ).resolves.toMatchObject({ freeTextAvailable: false });

    doubles.request.mockResolvedValueOnce(
      Response.json({ ...status, freeTextAvailable: true }),
    );
    await expect(
      getBigQueryExport({ data: { team: "team-test" } }),
    ).resolves.toMatchObject({ freeTextAvailable: true });
  });

  it("reads the dataset checks and Lumi-side problems the API reports", async () => {
    const problems = [
      { code: "DATASET_NOT_DEDICATED", detail: "rapport" },
      { code: "DATASET_TIME_TRAVEL_TOO_LONG", detail: "168" },
      { code: "TEAM_PROJECT_UNKNOWN" },
      { code: "EXPORT_JOB_DENIED" },
      { code: "FREE_TEXT_NOT_REMOVED" },
    ];
    doubles.request.mockResolvedValueOnce(
      Response.json({ ok: false, problems }),
    );
    await expect(
      verifyBigQueryExport({
        data: {
          team: "team-test",
          projectId: "team-test-dev-1234",
          datasetId: "lumi",
        },
      }),
    ).resolves.toEqual({ ok: true, value: { ok: false, problems } });
  });

  it.each([true, false])(
    "sends the selection and table format with free text set to %s",
    async (includeFreeText) => {
      doubles.request.mockResolvedValueOnce(Response.json(status));
      const fields = {
        projectId: "team-test-dev-1234",
        datasetId: "lumi",
        freeTextPvkConfirmed: includeFreeText,
        freeTextSurveys: includeFreeText
          ? [{ app: "a", surveyId: "landing" }]
          : [],
        selectedSurveys: [{ app: "a", surveyId: "landing" }],
      };
      await saveBigQueryExport({
        data: { team: "team-test", ...fields, freeTextInAnswers: true },
      });
      expect(doubles.request).toHaveBeenCalledWith(
        doubles.context,
        "team-test",
        "",
        "PUT",
        { ...fields, freeTextInAnswers: true },
      );
    },
  );

  it("rejects empty, duplicate, oversized and malformed selections without widening to all", () => {
    const fields = {
      team: "team-test",
      projectId: "team-test-dev-1234",
      datasetId: "lumi",
      freeTextSurveys: [],
    };
    const surveys = Array.from({ length: 200 }, (_, index) => ({
      app: String(index),
      surveyId: "same",
    }));
    const valid = (selectedSurveys: unknown) =>
      BigQueryExportSaveSchema.safeParse({
        ...fields,
        selectedSurveys,
        freeTextInAnswers: true,
      }).success;
    expect(valid(null)).toBe(true);
    expect(valid(undefined)).toBe(false);
    expect(valid(surveys)).toBe(true);
    for (const bad of [
      [],
      [surveys[0], surveys[0]],
      [...surveys, { app: "more", surveyId: "same" }],
      [{ app: " ", surveyId: "x" }],
      [{ app: "app", surveyId: "x\ny" }],
      [{ app: "app", surveyId: "x".repeat(256) }],
    ]) {
      expect(valid(bad)).toBe(false);
      expect(BigQuerySurveySelectionSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("requires a new dashboard tab to explicitly send both scope and table format", () => {
    const old = {
      team: "team-test",
      projectId: "team-test-dev-1234",
      datasetId: "lumi",
      includeFreeText: true,
    };
    expect(BigQueryExportSaveSchema.safeParse(old).success).toBe(false);
    expect(
      BigQueryExportSaveSchema.safeParse({ ...old, selectedSurveys: null })
        .success,
    ).toBe(false);
    expect(
      BigQueryExportSaveSchema.safeParse({ ...old, freeTextInAnswers: true })
        .success,
    ).toBe(false);
    expect(
      BigQueryExportSaveSchema.safeParse({
        ...old,
        selectedSurveys: null,
        freeTextInAnswers: true,
      }).success,
    ).toBe(false);
  });

  it("only opts in exact, distinct exported pairs, including in all-surveys mode", () => {
    const survey = { app: "a", surveyId: "same" };
    const selected = {
      team: "team-test",
      projectId: "team-test-dev-1234",
      datasetId: "lumi",
      freeTextInAnswers: true,
      selectedSurveys: [survey],
    };
    const valid = (freeTextSurveys: unknown, all = false) =>
      BigQueryExportSaveSchema.safeParse({
        ...selected,
        selectedSurveys: all ? null : selected.selectedSurveys,
        freeTextSurveys,
      }).success;
    expect(valid([survey])).toBe(true);
    expect(valid([{ ...survey, app: "b" }])).toBe(false);
    expect(valid([{ ...survey, app: "b" }], true)).toBe(true);
    expect(valid([], true)).toBe(true);
    for (const invalid of [
      null,
      undefined,
      true,
      [survey, survey],
      [{ app: "", surveyId: "same" }],
      Array.from({ length: 201 }, (_, i) => ({ ...survey, app: String(i) })),
    ]) {
      expect(valid(invalid, true)).toBe(false);
    }
  });

  it("asks for a fresh selection on a save conflict without assuming PVK coverage", async () => {
    const data = {
      team: "team-test",
      projectId: "team-test-dev-1234",
      datasetId: "lumi",
      freeTextSurveys: [{ app: "a", surveyId: "pulse" }],
      selectedSurveys: null,
      freeTextInAnswers: true as const,
    };
    expect(
      BigQueryExportSaveSchema.safeParse({
        ...data,
        freeTextPvkConfirmed: "true",
      }).success,
    ).toBe(false);
    doubles.request.mockResolvedValueOnce(Response.json({}, { status: 409 }));
    await expect(saveBigQueryExport({ data })).resolves.toEqual({
      ok: false,
      reason: "settings-changed",
    });
    expect(doubles.request.mock.calls[0]?.[4]).not.toHaveProperty(
      "freeTextPvkConfirmed",
    );
  });

  it("returns the problems that stopped a save", async () => {
    doubles.request.mockResolvedValueOnce(
      Response.json(
        {
          ok: false,
          problems: [{ code: "DATASET_TEAM_LABEL_MISMATCH", detail: "flex" }],
        },
        { status: 422 },
      ),
    );
    await expect(
      saveBigQueryExport({
        data: {
          team: "team-test",
          projectId: "team-test-dev-1234",
          datasetId: "lumi",
          freeTextSurveys: [],
          selectedSurveys: null,
          freeTextInAnswers: true,
        },
      }),
    ).resolves.toEqual({
      ok: false,
      reason: "problems",
      problems: [{ code: "DATASET_TEAM_LABEL_MISMATCH", detail: "flex" }],
    });
  });

  it("maps API answers to reasons the page can explain", async () => {
    const cases: Array<[number, string]> = [
      [400, "invalid-input"],
      [404, "not-configured"],
      [409, "unavailable"],
      [403, "unavailable"],
      [429, "limit"],
    ];
    for (const [code, reason] of cases) {
      doubles.request.mockResolvedValueOnce(
        Response.json({}, { status: code }),
      );
      await expect(
        runBigQueryExport({ data: { team: "team-test" } }),
      ).resolves.toEqual({ ok: false, reason });
    }
    doubles.request.mockResolvedValueOnce(Response.json({}, { status: 500 }));
    await expect(
      runBigQueryExport({ data: { team: "team-test" } }),
    ).rejects.toThrow("Kunne ikke bekrefte");
  });

  it("keeps a viewer's 4xx and gives 502 for failures in Lumi API", async () => {
    const read = () => getBigQueryExport({ data: { team: "team-test" } });

    doubles.request.mockResolvedValueOnce(Response.json({}, { status: 403 }));
    await expect(read()).rejects.toMatchObject({
      name: "HttpStatusError",
      status: 403,
      message:
        "BigQuery-eksporten kunne ikke hentes. Kontroller teamet og prøv igjen.",
    });
    doubles.request.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    await expect(read()).rejects.toMatchObject({
      name: "BadGatewayError",
      status: 502,
    });
    doubles.request.mockResolvedValueOnce(
      Response.json({ ...status, team: "another-team" }),
    );
    await expect(read()).rejects.toMatchObject({
      status: 502,
      message: "Uventet svar fra BigQuery-eksporten i Lumi API.",
    });
    doubles.request.mockResolvedValueOnce(Response.json({}, { status: 500 }));
    await expect(
      runBigQueryExport({ data: { team: "team-test" } }),
    ).rejects.toMatchObject({
      status: 502,
      message: "Kunne ikke bekrefte om endringen ble lagret.",
    });
  });

  it("calls verify, run and stop with the right method and path", async () => {
    doubles.request.mockResolvedValueOnce(
      Response.json({ ok: true, problems: [] }),
    );
    await verifyBigQueryExport({
      data: {
        team: "team-test",
        projectId: "team-test-dev-1234",
        datasetId: "lumi",
      },
    });
    doubles.request.mockResolvedValueOnce(
      Response.json(status, { status: 202 }),
    );
    await runBigQueryExport({ data: { team: "team-test" } });
    // An older API leaves out stopping, which then means the stop is done.
    doubles.request.mockResolvedValueOnce(
      Response.json({ tablesRemoved: true }),
    );
    await expect(
      stopBigQueryExport({ data: { team: "team-test" } }),
    ).resolves.toEqual({
      ok: true,
      value: { tablesRemoved: true, stopping: false },
    });
    doubles.request.mockResolvedValueOnce(
      Response.json({ tablesRemoved: false, stopping: true }),
    );
    await expect(
      stopBigQueryExport({ data: { team: "team-test" } }),
    ).resolves.toEqual({
      ok: true,
      value: { tablesRemoved: false, stopping: true },
    });

    expect(doubles.request.mock.calls.map((call) => call.slice(2, 4))).toEqual([
      ["/verify", "POST"],
      ["/run", "POST"],
      ["", "DELETE"],
      ["", "DELETE"],
    ]);
  });
});
