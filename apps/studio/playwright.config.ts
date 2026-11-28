import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:44310", channel: process.env.PLAYWRIGHT_CHANNEL || undefined },
  webServer: { command: "node e2e/server.ts", url: "http://127.0.0.1:44310", timeout: 30000 },
});
