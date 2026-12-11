import { defineConfig, devices } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";

const generatedDatabase =
  !process.env.PLAYWRIGHT_BASE_URL && !process.env.PLAYWRIGHT_TEST_DATABASE
    ? path.join(tmpdir(), `pm-playwright-${randomUUID()}.sqlite3`)
    : undefined;
const testDatabase = process.env.PLAYWRIGHT_TEST_DATABASE ?? generatedDatabase;

export default defineConfig({
  testDir: "./tests",
  globalTeardown: "./tests/global-teardown.ts",
  metadata: { generatedDatabase },
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command:
          "npm run build && uv run --directory ../backend uvicorn main:app --host 127.0.0.1 --port 3000",
        url: baseURL,
        reuseExistingServer: false,
        env: { DATABASE_PATH: testDatabase! },
        timeout: 240_000,
      },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
