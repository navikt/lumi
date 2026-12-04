/** Where this dashboard runs. `local` is a developer's own machine. */
export type DashboardEnvironment = "prod" | "dev" | "demo" | "local";

export interface EnvironmentLink {
  id: Exclude<DashboardEnvironment, "local">;
  label: string;
  /**
   * The front page. The environments share no data, so a survey, a project
   * or a version in one of them has no address in the others.
   */
  url: string;
}

/**
 * The deployed dashboards, in the order the header shows them. Prod and dev
 * use the same Nav login. The demo is open to everyone, so a visitor without
 * a Nav account who leaves it for prod or dev stops at the login.
 */
export const DEPLOYED_ENVIRONMENTS: readonly EnvironmentLink[] = [
  { id: "prod", label: "Prod", url: "https://lumi-dashboard.ansatt.nav.no/" },
  {
    id: "dev",
    label: "Dev",
    url: "https://lumi-dashboard.ansatt.dev.nav.no/",
  },
  {
    id: "demo",
    label: "Demo",
    url: "https://lumi-dashboard-demo.ekstern.dev.nav.no/",
  },
];
