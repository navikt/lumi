import { describe, expect, it, vi } from "vitest";

import { resolveDashboardEnvironment } from "../dashboardEnvironment";
import { resolveIsPublicDemo } from "../publicDemo";

vi.mock("@tanstack/react-start/server", () => ({
  setResponseStatus: vi.fn(),
}));
vi.mock("~/serverEnv", () => ({ serverEnv: {} }));

describe("resolveDashboardEnvironment", () => {
  it("tells prod from dev by the Nais cluster", () => {
    expect(
      resolveDashboardEnvironment({
        isMockMode: false,
        naisClusterName: "prod-gcp",
      }),
    ).toBe("prod");
    expect(
      resolveDashboardEnvironment({
        isMockMode: false,
        naisClusterName: "dev-gcp",
      }),
    ).toBe("dev");
  });

  it("treats the mock build on Nais as the demo, whatever the cluster", () => {
    expect(
      resolveDashboardEnvironment({
        isMockMode: true,
        naisClusterName: "dev-gcp",
      }),
    ).toBe("demo");
    expect(
      resolveDashboardEnvironment({
        isMockMode: true,
        naisClusterName: "prod-gcp",
      }),
    ).toBe("demo");
  });

  it("is local without a Nais cluster, with mock data or a local API", () => {
    expect(resolveDashboardEnvironment({ isMockMode: true })).toBe("local");
    expect(resolveDashboardEnvironment({ isMockMode: false })).toBe("local");
    expect(
      resolveDashboardEnvironment({ isMockMode: true, naisClusterName: "" }),
    ).toBe("local");
  });

  it("calls the same deployments demo as the read-only guard does", () => {
    for (const isMockMode of [true, false]) {
      for (const naisClusterName of [undefined, "", "dev-gcp", "prod-gcp"]) {
        const input = { isMockMode, naisClusterName };
        expect(resolveDashboardEnvironment(input) === "demo").toBe(
          resolveIsPublicDemo(input),
        );
      }
    }
  });
});
