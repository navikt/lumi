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
import { type BlockerParams, BlockerParamsSchema } from "~/types/schemas";
import { handleApiResponse } from "../fetchUtils";
import { assertMockTeamAccess } from "./fetchFilterBootstrap";

type BlockerActionParams = BlockerParams;

function toMockSearchParams(data: BlockerActionParams): URLSearchParams {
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

export const fetchBlockerServerFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(BlockerParamsSchema)
  .handler(async ({ data, context }): Promise<BlockerResponse> => {
    const { backendUrl, oboToken } = context as AuthContext;

    if (isMockMode()) {
      await mockDelay();
      assertMockTeamAccess(data.team);
      assertMockAnalysisBudget(mockFeedbackItems, data);
      return getMockBlockerStats(toMockSearchParams(data));
    }

    const backendParams = {
      team: data.team,
      includeArchived: data.includeArchived === "true" ? "true" : undefined,
      app: data.app,
      surveyId: data.surveyId,
      fromDate: data.fromDate,
      toDate: data.toDate,
      deviceType: data.deviceType,
      textResponse: data.textResponse,
      task: data.task,
      rating: data.rating,
      choice: data.choice,
    };

    const url = buildUrl(
      backendUrl,
      "/api/v1/intern/stats/blockers",
      backendParams,
    );
    const response = await lumiApiFetch(url, {
      headers: getHeaders(oboToken),
    });

    await handleApiResponse(response);

    return response.json() as Promise<BlockerResponse>;
  });
