import { createServerFn } from "@tanstack/react-start";
import { assertMockAnalysisBudget } from "~/mock/analysisBudget";
import { getMockTopTasksStats, mockFeedbackItems } from "~/mock/mockData";
import { lumiApiFetch } from "~/server/lumiApiFetch";
import { authMiddleware } from "~/server/middleware/auth";
import {
  type AuthContext,
  buildUrl,
  getHeaders,
  isMockMode,
  mockDelay,
} from "~/server/utils";
import type { TopTasksResponse } from "~/types/api";
import { TopTasksParamsSchema } from "~/types/schemas";
import { handleApiResponse } from "../fetchUtils";
import { assertMockTeamAccess } from "./fetchFilterBootstrap";
import {
  toStatsMockSearchParams,
  transformStatsToBackendParams,
} from "./fetchStats";

export const fetchTopTasksServerFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(TopTasksParamsSchema)
  .handler(async ({ data, context }): Promise<TopTasksResponse> => {
    const { backendUrl, oboToken } = context as AuthContext;

    if (isMockMode()) {
      await mockDelay();
      assertMockTeamAccess(data.team);
      assertMockAnalysisBudget(mockFeedbackItems, data);
      return getMockTopTasksStats(toStatsMockSearchParams(data));
    }

    const url = buildUrl(
      backendUrl,
      "/api/v1/intern/stats/top-tasks",
      transformStatsToBackendParams(data),
    );
    const response = await lumiApiFetch(url, {
      headers: getHeaders(oboToken),
    });

    await handleApiResponse(response);

    return response.json() as Promise<TopTasksResponse>;
  });
