import { createServerFn } from "@tanstack/react-start";
import { assertMockAnalysisBudget } from "~/mock/analysisBudget";
import { getMockTaskPriorityStats, mockFeedbackItems } from "~/mock/mockData";
import { lumiApiFetch } from "~/server/lumiApiFetch";
import { authMiddleware } from "~/server/middleware/auth";
import {
  type AuthContext,
  buildUrl,
  getHeaders,
  isMockMode,
  mockDelay,
} from "~/server/utils";
import type { TaskPriorityResponse } from "~/types/api";
import { TaskPriorityParamsSchema } from "~/types/schemas";
import { handleApiResponse } from "../fetchUtils";
import { assertMockTeamAccess } from "./fetchFilterBootstrap";
import {
  toStatsMockSearchParams,
  transformStatsToBackendParams,
} from "./fetchStats";

export const fetchTaskPriorityServerFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(TaskPriorityParamsSchema)
  .handler(async ({ data, context }): Promise<TaskPriorityResponse> => {
    const { backendUrl, oboToken } = context as AuthContext;

    if (isMockMode()) {
      await mockDelay();
      assertMockTeamAccess(data.team);
      assertMockAnalysisBudget(mockFeedbackItems, data);
      return getMockTaskPriorityStats(toStatsMockSearchParams(data));
    }

    const url = buildUrl(
      backendUrl,
      "/api/v1/intern/stats/task-priority",
      transformStatsToBackendParams(data),
    );
    const response = await lumiApiFetch(url, {
      headers: getHeaders(oboToken),
    });

    await handleApiResponse(response);

    return response.json() as Promise<TaskPriorityResponse>;
  });
