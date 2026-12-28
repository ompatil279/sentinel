import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3000",
    launchOptions: {
      args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
      executablePath: process.env.CHROMIUM,
    },
  },
  webServer: [
    {
      command: "uv run uvicorn gateway.main:app --app-dir services/api-gateway",
      url: "http://127.0.0.1:8000/health",
    },
    { command: "npm start", url: "http://127.0.0.1:3000" },
  ],
});
