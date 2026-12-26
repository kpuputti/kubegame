import { defineConfig, devices } from '@playwright/test';

// The static build served from a sub-path, as on GitHub Pages
// (BASE_PATH=/kubegame/). Builds into dist/subpath and serves it with
// `vite preview`, which honours the same base. Part of `pnpm verify`.
const port = 4180;
const base = '/kubegame/';
const env = `BASE_PATH=${base}`;

export default defineConfig({
  testDir: './e2e-subpath',
  forbidOnly: true,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command:
      `${env} pnpm exec vite build --outDir dist/subpath --emptyOutDir --logLevel warn && ` +
      `${env} pnpm exec vite preview --outDir dist/subpath --port ${port} --strictPort`,
    url: `http://localhost:${port}${base}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
