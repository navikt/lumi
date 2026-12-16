// @vitest-environment node
import { INVALID_SPAN_CONTEXT, trace } from "@opentelemetry/api";
import { afterEach, expect, it, vi } from "vitest";
import { stripTraceQuery } from "../requestTrace";

afterEach(() => {
  vi.restoreAllMocks();
});

it("clears both versions of the HTTP attributes on a dashboard reload", () => {
  const span = trace.wrapSpanContext(INVALID_SPAN_CONTEXT);
  const setAttributes = vi.spyOn(span, "setAttributes");
  vi.spyOn(trace, "getActiveSpan").mockReturnValue(span);
  stripTraceQuery(
    new Request("https://lumi.example/feedback?query=testord&phrase=tekst:ord"),
  );
  expect(setAttributes).toHaveBeenCalledWith({
    "http.url": "https://lumi.example/feedback",
    "http.target": "/feedback",
    "url.full": "https://lumi.example/feedback",
    "url.original": "/feedback",
    "url.query": "",
  });
});

it("can run with tracing off", () => {
  vi.spyOn(trace, "getActiveSpan").mockReturnValue(undefined);
  stripTraceQuery(new Request("https://lumi.example/feedback?query=testord"));
});
