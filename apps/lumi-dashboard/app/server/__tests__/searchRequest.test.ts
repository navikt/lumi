// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { LUMI_API_READ_TIMEOUT_MESSAGE } from "~/utils/apiErrorMessages";
import { searchRequest } from "../searchRequest";

const context = { backendUrl: "http://localhost", oboToken: "test-token" };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("search requests", () => {
  for (const path of [
    "/api/v1/intern/feedback",
    "/api/v1/intern/export",
  ] as const) {
    it(`keeps search text out of the ${path} URL`, async () => {
      const fetch = vi
        .fn()
        .mockImplementation(() => Promise.resolve(Response.json({})));
      vi.stubGlobal("fetch", fetch);
      const filters = { team: "flex", tag: ["a", "b"] };
      for (const terms of [
        { query: "syntetisk tekst" },
        { phrase: "tekst:ord" },
      ]) {
        await searchRequest(context, path, { ...filters, ...terms });
        expect(fetch).toHaveBeenLastCalledWith(
          `http://localhost${path}?team=flex&tag=a&tag=b`,
          expect.objectContaining({
            method: "POST",
            body: JSON.stringify(terms),
            headers: expect.objectContaining({
              Authorization: "Bearer test-token",
            }),
          }),
        );
      }
      await searchRequest(context, path, filters);
      expect(fetch.mock.calls.at(-1)?.[1].body).toBeUndefined();
      expect(fetch.mock.calls.at(-1)?.[1].method).toBeUndefined();
    });
  }

  it("treats a timeout as a read failure even when searching via POST", async () => {
    vi.stubGlobal(
      "fetch",
      (_url: string, { signal }: RequestInit) =>
        new Promise((_, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason));
        }),
    );
    await expect(
      searchRequest(context, "/api/v1/intern/feedback", { query: "tekst" }, 10),
    ).rejects.toMatchObject({
      status: 504,
      message: LUMI_API_READ_TIMEOUT_MESSAGE,
    });
  });
});
