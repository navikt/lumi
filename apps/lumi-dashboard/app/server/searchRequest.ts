import { LumiApiTimeoutError, lumiApiFetch } from "~/server/lumiApiFetch";
import { type AuthContext, buildUrl, getHeaders } from "~/server/utils";

type SearchParams = Record<string, string | string[] | undefined> & {
  query?: string;
  phrase?: string;
};

/** Keep search text out of both HTTP client and server span URLs. */
export async function searchRequest(
  { backendUrl, oboToken }: AuthContext,
  path: "/api/v1/intern/feedback" | "/api/v1/intern/export",
  { query, phrase, ...filters }: SearchParams,
  timeoutMs?: number,
) {
  const url = buildUrl(backendUrl, path, filters);
  const headers = getHeaders(oboToken);
  if (!query?.trim() && !phrase) {
    return lumiApiFetch(url, { headers }, timeoutMs);
  }
  try {
    return await lumiApiFetch(
      url,
      {
        method: "POST",
        headers,
        body: JSON.stringify(phrase ? { phrase } : { query }),
      },
      timeoutMs,
    );
  } catch (error) {
    // A timed-out search is safe to retry, even when sent as a POST.
    if (error instanceof LumiApiTimeoutError)
      throw new LumiApiTimeoutError("GET");
    throw error;
  }
}
