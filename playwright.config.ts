import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  reporter: "list",
  timeout: 60_000,
  use: {
    baseURL: "http://127.0.0.1:3001",
    ...devices["iPhone 13"],
    browserName: "chromium",
  },
  webServer: {
    command: "pnpm dev --hostname 127.0.0.1 --port 3001",
    url: "http://127.0.0.1:3001",
    reuseExistingServer: false,
    env: { NEXT_DIST_DIR: ".next-e2e" },
    timeout: 120_000,
  },
});
