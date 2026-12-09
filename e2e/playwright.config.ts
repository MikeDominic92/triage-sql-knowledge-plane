import { defineConfig } from "@playwright/test";

// Serves the built frontend/dist (browser mode) and runs the flagship suite.
// Set BASE_URL to target an already running server instead. RG_PORT moves the
// local preview off 4173 when another app is using it.
const port = process.env.RG_PORT ?? "4173";
const baseURL = process.env.BASE_URL ?? `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: ".",
  testMatch: "flagship.spec.ts",
  outputDir: "test-results",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure", acceptDownloads: true },
  projects: [
    { name: "desktop-1440-light", use: { browserName: "chromium", viewport: { width: 1440, height: 900 }, colorScheme: "light" } },
    { name: "mobile-390-dark", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, colorScheme: "dark" } },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: `npm run build && npx vite preview --host 127.0.0.1 --port ${port} --strictPort`,
        cwd: "../frontend",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
