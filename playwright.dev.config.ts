import { defineConfig, devices } from '@playwright/test';

// Dev-only browser checks (the /playground route only exists in dev builds).
// Run with `pnpm e2e:dev`; not part of `pnpm verify`, which tests the production build.
// Reuses a running `pnpm dev --port 5173` (Vite allows one dev server per project).
const port = 5173;

export default defineConfig({
  testDir: './e2e-dev',
  forbidOnly: true,
  retries: 0,
  timeout: 120_000,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: `pnpm exec vite --port ${port} --strictPort`,
    port,
    reuseExistingServer: true,
  },
});
