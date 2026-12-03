import { defineConfig, devices } from "@playwright/test";

/**
 * Configuration isolée pour les tests de la page d'accueil FSA.
 *
 * Aucun `webServer` : le serveur de prévisualisation (`next dev --webpack
 * -p 3210`, base PostgreSQL dédiée sur 5544) est démarré séparément, dans le
 * worktree `home-tests`. On cible donc uniquement `HOME_PREVIEW_URL`.
 *
 * Rejouer :
 *   HOME_PREVIEW_URL=http://127.0.0.1:3210 \
 *     npx playwright test -c e2e/homepage.playwright.config.ts
 */
const baseURL = process.env.HOME_PREVIEW_URL?.trim() || "http://127.0.0.1:3210";

export default defineConfig({
  // Les chemins sont relatifs au fichier de config (ici `e2e/`).
  testDir: ".",
  testMatch: /homepage-responsive\.e2e\.ts/,
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 20_000 },
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile:
          process.env.HOME_PLAYWRIGHT_JSON ||
          "/tmp/opencode/home-preview-results.json",
      },
    ],
  ],
  outputDir: "/tmp/opencode/home-preview-test-results",
  use: {
    baseURL,
    trace: "off",
    screenshot: "off",
    actionTimeout: 30_000,
    navigationTimeout: 90_000,
  },
  projects: [
    {
      name: "home-chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
