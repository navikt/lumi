import { defineConfig, devices } from "@playwright/test";

const DEFAULT_E2E_PORT = 3100;
const productionBuild = process.env.PLAYWRIGHT_PRODUCTION === "true";
const E2E_PORT = (() => {
  const raw = process.env.PLAYWRIGHT_PORT ?? process.env.E2E_PORT;
  if (!raw) return DEFAULT_E2E_PORT;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : DEFAULT_E2E_PORT;
})();

/**
 * Playwright E2E test configuration.
 * Tests run against the local dev server with mock data.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.E2E_RETRIES
    ? Number(process.env.E2E_RETRIES)
    : process.env.CI
      ? 2
      : 0,
  // TanStack Start's development server is not isolated per worker. Parallel
  // server-function requests can crash the shared Vite process and leave an
  // error overlay that makes otherwise unrelated tests fail or pass falsely.
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 1,
  reporter: process.env.CI
    ? [
        ["list"],
        ["json", { outputFile: "e2e-results.json" }],
        ["html", { open: "never" }],
      ]
    : "html",
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    // Force the expected port so Playwright doesn't probe the wrong server if 3000 is taken.
    command: productionBuild
      ? "pnpm run build && pnpm run start"
      : `pnpm run dev --port ${E2E_PORT} --strictPort`,
    // Avoid depending on SSR route readiness: Vite always serves this when the dev server is up.
    url: `http://localhost:${E2E_PORT}/${productionBuild ? "" : "@vite/client"}`,
    reuseExistingServer: !process.env.CI && !productionBuild,
    timeout: 300000,
    env: {
      USE_MOCK_DATA: "true",
      LUMI_E2E_FIXTURES: "true",
      PORT: String(E2E_PORT),
      LUMI_DASHBOARD_ASSET_BASE_URL: "/",
    },
  },
});
