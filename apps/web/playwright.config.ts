import { defineConfig, devices } from '@playwright/test';

const origin = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:5173';

/** Runs against the whole application: start it first with `pnpm app:up`. */
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  forbidOnly: true,
  // No traces or videos: they would record passwords and, later, patient data.
  use: { baseURL: origin, locale: 'bn-BD' },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    // WebKit, like Safari, refuses Secure cookies over plain http, even on this machine.
    ...(origin.startsWith('https:')
      ? [{ name: 'webkit', use: { ...devices['Desktop Safari'], ignoreHTTPSErrors: true } }]
      : []),
  ],
});
