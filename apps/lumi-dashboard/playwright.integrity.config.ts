import { defineConfig } from "@playwright/test";

const port = 3227;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./integrity",
  use: { baseURL },
  workers: 1,
  webServer: {
    command: "pnpm run build && pnpm run start",
    env: {
      HOST: "127.0.0.1",
      PORT: String(port),
      VITE_MOCK_DATA: "true",
      LUMI_DASHBOARD_ASSET_BASE_URL:
        "https://cdn.nav.no/team-esyfo/lumi-dashboard/client/",
    },
    url: baseURL + "/api/internal/isAlive",
    timeout: 120000,
  },
});
