import { afterEach, expect, it, vi } from "vitest";
import { mockDelay } from "../utils";

const env = vi.hoisted(() => ({ LUMI_E2E_FIXTURES: "false" }));
vi.mock("~/serverEnv", () => ({ serverEnv: env }));

afterEach(() => {
  vi.useRealTimers();
});

it("keeps the demo delay and skips artificial latency only for browser fixtures", async () => {
  vi.useFakeTimers();
  const finished = vi.fn();
  const demo = mockDelay().then(finished);
  await vi.advanceTimersByTimeAsync(499);
  expect(finished).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await demo;
  expect(finished).toHaveBeenCalledOnce();

  env.LUMI_E2E_FIXTURES = "true";
  await mockDelay();
  await mockDelay(300);
  expect(vi.getTimerCount()).toBe(0);
});
