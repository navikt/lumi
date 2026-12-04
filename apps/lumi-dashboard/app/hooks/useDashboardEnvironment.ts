import { rootRouteId, useLoaderData } from "@tanstack/react-router";

import type { DashboardEnvironment } from "~/config/environments";

/**
 * The environment the root loader fetched for this page. Undefined where the
 * root route has no loader, as in tests that build their own route tree.
 */
export function useDashboardEnvironment(): DashboardEnvironment | undefined {
  const rootData: { environment?: DashboardEnvironment } | undefined =
    useLoaderData({ from: rootRouteId });
  return rootData?.environment;
}
