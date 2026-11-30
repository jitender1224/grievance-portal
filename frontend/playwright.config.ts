import { defineConfig } from '@playwright/test';

/**
 * Real-browser checks (plan 04 J3): the installed Google Chrome (no browser download), a 360 px phone viewport,
 * one worker because the specs share one seeded stack started by global-setup.
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  reporter: [['list']],
  use: {
    channel: 'chrome',
    headless: true,
    baseURL: 'https://localhost:15173',
    ignoreHTTPSErrors: true,
    viewport: { width: 360, height: 740 },
    trace: 'retain-on-failure',
  },
});
