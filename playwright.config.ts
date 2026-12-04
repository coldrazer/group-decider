import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 4173);

// The test server's stats key (/dashboard/stats). Set here so the server (started below,
// which inherits this environment) and the specs (e2e/dashboard.spec.ts) share it.
process.env.STATS_KEY ??= 'e2e-only-stats-key-not-a-secret';

/**
 * `npm run test:e2e`: the whole loop in real browsers on phone-sized screens, against a
 * production build on a cold database (scripts/e2e-server.mjs). First time on a machine:
 * `npx playwright install --with-deps chromium`.
 */
export default defineConfig({
  testDir: 'e2e',
  // One embedded database, one test at a time.
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }],
  webServer: {
    command: 'node scripts/e2e-server.mjs',
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false, // never test someone's long-running server by accident
    timeout: 300_000, // includes the production build
  },
});
