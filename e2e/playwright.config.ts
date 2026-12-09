import { defineConfig } from "@playwright/test";
import type { FlagshipOptions } from "./flagship.spec";

// BASE_URL lets the suite target a live stack (python run.py on :8000 or
// docker compose). Without it, the static demo build is served by vite preview.
const baseURL = process.env.BASE_URL ?? "http://127.0.0.1:4173";
const useLocalServer = !process.env.BASE_URL;

const VIEWPORTS = [
  { name: "mobile-320", width: 320, height: 728 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1440", width: 1440, height: 900 },
] as const;

export default defineConfig<FlagshipOptions>({
  testDir: ".",
  testMatch: "flagship.spec.ts",
  outputDir: "test-results",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: VIEWPORTS.flatMap((vp) =>
    (["light", "dark"] as const).map((theme) => ({
      name: `${vp.name}-${theme}`,
      use: {
        browserName: "chromium" as const,
        viewport: { width: vp.width, height: vp.height },
        colorScheme: theme,
        theme,
        isMobile: false,
      },
    })),
  ),
  webServer: useLocalServer
    ? {
        command: "npm run build:demo && npm run preview",
        cwd: "../frontend",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      }
    : undefined,
});
