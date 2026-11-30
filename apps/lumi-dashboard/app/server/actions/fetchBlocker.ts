import { createServerFn } from "@tanstack/react-start";
import { assertMockAnalysisBudget } from "~/mock/analysisBudget";
import { getMockBlockerStats, mockFeedbackItems } from "~/mock/mockData";
import { lumiApiFetch } from "~/server/lumiApiFetch";
import { authMiddleware } from "~/server/middleware/auth";
import {
  type AuthContext,
  buildUrl,
  getHeaders,
  isMockMode,
  mockDelay,
} from "~/server/utils";
import type { BlockerResponse } from "~/types/api";
import { BlockerParamsSchema } from "~/types/schemas";
import { handleApiResponse } from "../fetchUtils";
import { assertMockTeamAccess } from "./fetchFilterBootstrap";
import {
  toStatsMockSearchParams,
  transformStatsToBackendParams,
} from "./fetchStats";

export const fetchBlockerServerFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(BlockerParamsSchema)
  .handler(async ({ data, context }): Promise<BlockerResponse> => {
    const { backendUrl, oboToken } = context as AuthContext;

    if (isMockMode()) {
      await mockDelay();
      assertMockTeamAccess(data.team);
      assertMockAnalysisBudget(mockFeedbackItems, data);
      return getMockBlockerStats(toStatsMockSearchParams(data));
    }

    const url = buildUrl(
      backendUrl,
      "/api/v1/intern/stats/blockers",
      transformStatsToBackendParams(data),
    );
    const response = await lumiApiFetch(url, {
      headers: getHeaders(oboToken),
    });

    await handleApiResponse(response);

    return response.json() as Promise<BlockerResponse>;
  });
