import { defineConfig, devices } from '@playwright/test';

const url = 'http://localhost:4173';

export default defineConfig({
  testDir: 'apps/web/e2e',
  timeout: 15_000,
  outputDir: 'node_modules/.cache/playwright',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  // Regular Chrome: the bundled Chromium does not support every video format.
  projects: [{ name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } }],
  use: { baseURL: url },
  webServer: [
    {
      command: 'vp -C apps/web build && vp -C apps/web preview --port 4173 --strictPort',
      url,
      reuseExistingServer: false,
    },
    {
      command: 'cargo run --quiet --manifest-path server/Cargo.toml',
      port: 4180,
      reuseExistingServer: false,
      // The first build compiles all the libraries.
      timeout: 180_000,
    },
  ],
});
