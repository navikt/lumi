import { beforeEach, describe, expect, it } from "vitest";
import {
  mockBigQueryExportRequest,
  resetMockBigQueryExport,
  setMockBigQueryFreeText,
} from "~/mock/bigQueryExport";

const team = "team-esyfo";
const project = "team-esyfo-dev-1a2b";

const scope = {
  selectedSurveys: null,
  freeTextSurveys: [],
  freeTextInAnswers: true,
};
const withText = {
  app: "syfo-oppfolgingsplan-frontend",
  surveyId: "survey-vurdering",
};

async function call(
  path: string,
  method: string,
  body?: unknown,
  now = 1_000_000,
) {
  const response = mockBigQueryExportRequest(team, path, method, body, now);
  return { status: response.status, body: await response.json() };
}

beforeEach(() => resetMockBigQueryExport());

describe("mock BigQuery export", () => {
  it("explains problems before it saves anything", async () => {
    expect(
      (
        await call("/verify", "POST", {
          projectId: "annet-prosjekt-1",
          datasetId: "lumi",
        })
      ).body.problems,
    ).toEqual([{ code: "PROJECT_NOT_TEAM_PROJECT", detail: project }]);
    expect(
      (
        await call("", "PUT", {
          projectId: project,
          datasetId: "mangler_tilgang",
          ...scope,
        })
      ).status,
    ).toBe(422);
    expect((await call("", "GET")).body.destination).toBeNull();
  });

  it("gives the dataset problems the page explains", async () => {
    const problems = async (datasetId: string) =>
      (await call("/verify", "POST", { projectId: project, datasetId })).body
        .problems;
    expect(await problems("andre_tabeller")).toEqual([
      { code: "DATASET_NOT_DEDICATED", detail: "rapport" },
    ]);
    expect(await problems("lang_tidsreise")).toEqual([
      { code: "DATASET_TIME_TRAVEL_TOO_LONG", detail: "168" },
    ]);
    expect(await problems("nais_nede")).toEqual([
      { code: "TEAM_PROJECT_UNKNOWN" },
    ]);
    expect(await problems("lumi")).toEqual([]);
  });

  it("keeps the selected app and survey pairs and queues a run when they change", async () => {
    const fields = {
      projectId: project,
      datasetId: "lumi",
      ...scope,
    };
    const selectedSurveys = [
      { app: "a", surveyId: "pulse" },
      { app: "b", surveyId: "pulse" },
    ];
    const restricted = { ...fields, selectedSurveys };
    await call("", "PUT", restricted);
    expect((await call("", "GET")).body.destination.selectedSurveys).toEqual(
      selectedSurveys,
    );
    expect(
      (await call("", "PUT", { ...restricted, selectedSurveys: [] })).status,
    ).toBe(400);
    expect(
      (await call("", "PUT", { ...fields, freeTextSurveys: undefined })).status,
    ).toBe(400);
    const reordered = await call(
      "",
      "PUT",
      { ...restricted, selectedSurveys: [...selectedSurveys].reverse() },
      1_005_000,
    );
    expect(reordered.body.destination.runState).toBe("IDLE");
    const changed = await call(
      "",
      "PUT",
      { ...restricted, selectedSurveys: [selectedSurveys[0]] },
      1_006_000,
    );
    expect(changed.body.destination.runState).toBe("QUEUED");
    expect(changed.body.destination.selectedSurveys).toEqual([
      selectedSurveys[0],
    ]);
    expect(
      (
        await call(
          "",
          "PUT",
          { ...restricted, selectedSurveys: null },
          1_007_000,
        )
      ).body.destination.selectedSurveys,
    ).toBeNull();
  });

  it("keeps free text explicit in all-surveys mode and requeues when removed", async () => {
    const fields = { projectId: project, datasetId: "lumi", ...scope };
    const { body } = await call("", "GET");
    expect(body.freeTextEligibleSurveys).toContainEqual(withText);
    const request = { ...fields, freeTextSurveys: [withText] };
    expect((await call("", "PUT", request)).status).toBe(409);
    expect(
      (await call("", "PUT", { ...request, freeTextPvkConfirmed: false }))
        .status,
    ).toBe(409);
    expect((await call("", "GET")).body.destination).toBeNull();
    const save = { ...request, freeTextPvkConfirmed: true };
    expect(
      (
        await call("", "PUT", {
          ...save,
          freeTextSurveys: [{ ...withText, app: "other" }],
        })
      ).status,
    ).toBe(400);
    expect(
      (await call("", "PUT", save)).body.destination.freeTextSurveys,
    ).toEqual([withText]);
    expect((await call("", "PUT", request)).status).toBe(200);
    expect(
      (await call("", "PUT", { ...request, datasetId: "nytt" })).status,
    ).toBe(409);
    expect(
      (await call("", "PUT", fields, 1_006_000)).body.destination,
    ).toMatchObject({ runState: "QUEUED", freeTextSurveys: [] });
  });

  it("queues, runs and finishes an export over time", async () => {
    await call("", "PUT", {
      projectId: project,
      datasetId: "lumi",
      ...scope,
      freeTextPvkConfirmed: true,
      freeTextSurveys: [withText],
    });
    expect(
      (await call("", "GET", undefined, 1_000_100)).body.destination.runState,
    ).toBe("QUEUED");
    expect(
      (await call("", "GET", undefined, 1_001_500)).body.destination.runState,
    ).toBe("RUNNING");
    const done = (await call("", "GET", undefined, 1_005_000)).body.destination;
    expect(done.runState).toBe("IDLE");
    expect(done.lastRun.status).toBe("SUCCEEDED");
    expect(done.lastSuccessRows.fritekst).toBeGreaterThan(0);
  });

  it("lets a new run wait until five minutes after the previous start", async () => {
    await call("", "PUT", {
      projectId: project,
      datasetId: "lumi",
      ...scope,
    });
    const firstStart = 1_001_000;
    const queued = (await call("/run", "POST", undefined, 1_010_000)).body
      .destination;
    expect(queued.runState).toBe("QUEUED");
    expect(Date.parse(queued.nextScheduledRunAt)).toBe(firstStart + 300_000);
    expect(
      (await call("", "GET", undefined, firstStart + 299_000)).body.destination
        .runState,
    ).toBe("QUEUED");
    expect(
      (await call("", "GET", undefined, firstStart + 301_000)).body.destination
        .runState,
    ).toBe("RUNNING");
  });

  it("opens free text per team and refuses it where it is closed", async () => {
    expect((await call("", "GET")).body.freeTextAvailable).toBe(true);
    setMockBigQueryFreeText(team, false);
    expect((await call("", "GET")).body.freeTextAvailable).toBe(false);
    expect(
      (
        await call("", "PUT", {
          projectId: project,
          datasetId: "lumi",
          ...scope,
          freeTextPvkConfirmed: true,
          freeTextSurveys: [withText],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call("", "PUT", {
          projectId: project,
          datasetId: "lumi",
          ...scope,
        })
      ).status,
    ).toBe(200);
    resetMockBigQueryExport();
    expect((await call("", "GET")).body.freeTextAvailable).toBe(true);
  });

  it("stops and reports a missing export", async () => {
    await call("", "PUT", {
      projectId: project,
      datasetId: "lumi",
      ...scope,
    });
    expect((await call("", "DELETE")).body).toEqual({
      tablesRemoved: true,
      stopping: false,
    });
    expect((await call("", "DELETE")).status).toBe(404);
    expect((await call("/run", "POST")).status).toBe(404);
  });

  it("finishes a stop during a run when the run is done, and refuses changes until then", async () => {
    await call("", "PUT", {
      projectId: project,
      datasetId: "lumi",
      ...scope,
    });
    const duringRun = 1_002_000;
    expect((await call("", "DELETE", undefined, duringRun)).body).toEqual({
      tablesRemoved: false,
      stopping: true,
    });
    expect(
      (await call("", "GET", undefined, duringRun)).body.destination.stopping,
    ).toBe(true);
    expect((await call("/run", "POST", undefined, duringRun)).status).toBe(409);
    expect(
      (
        await call(
          "",
          "PUT",
          { projectId: project, datasetId: "lumi", ...scope },
          duringRun,
        )
      ).status,
    ).toBe(409);

    expect(
      (await call("", "GET", undefined, 1_005_000)).body.destination,
    ).toBeNull();
  });

  it("refuses teams the user cannot access and shows the pilot state", async () => {
    expect(
      mockBigQueryExportRequest("another-team", "", "GET", undefined).status,
    ).toBe(403);
    const pilot = await mockBigQueryExportRequest(
      "team-ny",
      "",
      "GET",
      undefined,
    ).json();
    expect(pilot.availability).toBe("PILOT_ONLY");
    expect(pilot.available).toBe(false);
    expect(pilot.freeTextAvailable).toBe(false);
  });
});
