import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";
const port = process.env.PLAYWRIGHT_PORT ?? "3000";
export default defineConfig({
  testDir: "tests/browser",
  fullyParallel: true,
  outputDir: join(tmpdir(), "lendloop-playwright"),
  preserveOutput: "never",
  use: {
    baseURL: `http://localhost:${port}`,
    locale: "en-US",
    timezoneId: "UTC",
    reducedMotion: "reduce",
    screenshot: "off",
    trace: "off",
    video: "off",
  },
  webServer: {
    command: `npm run ${process.env.PLAYWRIGHT_PRODUCTION ? "start" : "dev:frontend"} -- --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
  },
  reporter: "list",
});
