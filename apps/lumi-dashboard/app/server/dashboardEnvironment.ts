import { createServerFn } from "@tanstack/react-start";

import type { DashboardEnvironment } from "~/config/environments";
import { isMockMode } from "~/server/utils";
import { serverEnv } from "~/serverEnv";

export interface DashboardEnvironmentInput {
  isMockMode: boolean;
  naisClusterName?: string;
}

/**
 * Nais sets NAIS_CLUSTER_NAME in every pod, and Lumi is deployed to dev-gcp
 * and prod-gcp only. The demo is the mock build on Nais, by the same rule as
 * `resolveIsPublicDemo` in `publicDemo.ts`. Without a cluster the dashboard
 * runs on a developer's machine.
 */
export function resolveDashboardEnvironment({
  isMockMode,
  naisClusterName,
}: DashboardEnvironmentInput): DashboardEnvironment {
  if (!naisClusterName) return "local";
  if (isMockMode) return "demo";
  return naisClusterName === "prod-gcp" ? "prod" : "dev";
}

/**
 * Public like the address it follows from, so it needs no login. The demo
 * has none.
 */
export const fetchDashboardEnvironmentServerFn = createServerFn({
  method: "GET",
}).handler(async () =>
  resolveDashboardEnvironment({
    isMockMode: isMockMode(),
    naisClusterName: serverEnv.NAIS_CLUSTER_NAME,
  }),
);
