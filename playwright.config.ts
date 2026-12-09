import { defineConfig, devices } from '@playwright/test';

/** Fixed, and deliberately not Vite's default preview port (4173), so the two never collide. */
const PORT = 4317;
const OUT_DIR = 'dist-e2e';

/**
 * Normally Playwright runs the Chromium that `npx playwright install chromium` downloaded.
 * Set PW_CHROMIUM_PATH to run an already-installed Chromium instead (sandboxes, locked-down machines).
 * It is for Chromium only: Firefox and WebKit always run the browsers Playwright downloaded.
 */
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;
/** Every browser runs the tests in the same window size. */
const viewport = { width: 1440, height: 900 };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // On CI a failed test is run once more, so one unlucky timing on a busy runner does not turn the
  // whole run red. A test that passes only the second time is "flaky": the GitHub reporter marks it
  // on the run's page, with its file and line, and it is to be fixed, not left to the retry.
  // Locally nothing is retried: a failure there is always seen.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
    actionTimeout: 5_000,
  },
  // `npm run e2e` runs Chromium only (see package.json); CI runs each project in a job of its own.
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport, launchOptions: { executablePath } },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'], viewport },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], viewport },
    },
  ],
  // Always a fresh production build: the tests exercise what would be deployed.
  // It goes to its own folder and skips Vite's one-preview-per-project lock, so a
  // `npm run preview` that is already open keeps working and is left untouched.
  webServer: {
    command: `npx vite build --outDir ${OUT_DIR} --logLevel warn && npx vite preview --outDir ${OUT_DIR} --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
