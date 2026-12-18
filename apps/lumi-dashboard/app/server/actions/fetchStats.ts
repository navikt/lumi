import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getMockStats } from "~/mock/mockData";
import { lumiApiFetch } from "~/server/lumiApiFetch";
import { authMiddleware } from "~/server/middleware/auth";
import {
  type AuthContext,
  buildUrl,
  getHeaders,
  isMockMode,
  mockDelay,
} from "~/server/utils";
import type { FeedbackStats } from "~/types/api";
import { type StatsParams, StatsParamsSchema } from "~/types/schemas";
import { handleApiResponse } from "../fetchUtils";
import { assertMockTeamAccess } from "./fetchFilterBootstrap";

export const STATS_DASHBOARD_PATH = "/api/v1/intern/stats/dashboard" as const;

export type StatsActionParams = StatsParams;

export function toStatsMockSearchParams(
  data: StatsActionParams,
): URLSearchParams {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) {
      if (value.length > 0) {
        searchParams.set(key, value.join(","));
      }
      continue;
    }

    if (value) {
      searchParams.set(key, value);
    }
  }
  return searchParams;
}

export function transformStatsToBackendParams(data: StatsActionParams) {
  return {
    team: data.team,
    includeArchived: data.includeArchived === "true" ? "true" : undefined,
    app: data.app,
    surveyId: data.surveyId,
    fromDate: data.fromDate,
    toDate: data.toDate,
    deviceType: data.deviceType,
    textResponse: data.textResponse,
    segment: data.segment?.split(",").filter(Boolean),
    task: data.task,
    rating: data.rating,
    choice: data.choice,
  };
}

export function buildStatsDashboardUrl(
  backendUrl: string,
  data: StatsActionParams,
) {
  return buildUrl(
    backendUrl,
    STATS_DASHBOARD_PATH,
    transformStatsToBackendParams(data),
  );
}

async function readStats(
  data: StatsActionParams,
  { backendUrl, oboToken }: AuthContext,
): Promise<FeedbackStats> {
  if (isMockMode()) {
    await mockDelay();
    assertMockTeamAccess(data.team);
    return getMockStats(toStatsMockSearchParams(data));
  }

  const url = buildStatsDashboardUrl(backendUrl, data);
  const response = await lumiApiFetch(url, {
    headers: getHeaders(oboToken),
  });

  await handleApiResponse(response);

  return response.json() as Promise<FeedbackStats>;
}

export const fetchStatsServerFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(StatsParamsSchema)
  .handler(async ({ data, context }) =>
    readStats(data, context as AuthContext),
  );

// Keep answer samples and statistics on the server. The SQL picker only
// needs the questions that can occur in the svar table.
export const fetchExportQuestions = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(
    z
      .object({
        team: z.string().min(1).max(255),
        app: z.string().min(1),
        surveyId: z.string().min(1),
      })
      .strict(),
  )
  .handler(async ({ data, context }) => {
    const stats = await readStats(
      { ...data, includeArchived: "true" },
      context as AuthContext,
    );
    return stats.fieldStats.flatMap(({ fieldId, fieldType, label }) =>
      fieldType === "RATING" ||
      fieldType === "SINGLE_CHOICE" ||
      fieldType === "MULTI_CHOICE"
        ? [{ fieldId, fieldType, label }]
        : [],
    );
  });
