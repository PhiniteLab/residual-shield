import { defineConfig } from '@playwright/test';

const port = Number(process.env.PLAYWRIGHT_BASE_PORT ?? 3000);
const baseURL = `http://127.0.0.1:${port}`;
// The demo is built for the path that it has on the project's website.
const demoBase = '/residual-shield/demo/';
const demoURL = `http://127.0.0.1:${port + 1}${demoBase}`;

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  timeout: 120_000,
  expect: {
    // The 3D view is drawn without a graphics chip here, and the flight waits for it.
    timeout: 30_000,
  },
  projects: [
    { name: 'live', testIgnore: 'demo.spec.ts' },
    { name: 'demo', testMatch: 'demo.spec.ts', use: { baseURL: demoURL } },
  ],
  use: {
    browserName: 'chromium',
    baseURL,
    viewport: { width: 1440, height: 900 },
    headless: true,
    trace: 'on-first-retry',
  },
  webServer: [{
    command: `npm run dev:test -- --host 127.0.0.1 --port ${port} --strictPort`,
    env: {
      VITE_BACKEND_WS_URL: 'ws://127.0.0.1:9/ws/uav-digital-twin',
    },
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  }, {
    command: `npm run build -- --base=${demoBase} --outDir dist/demo && npm run preview -- --base=${demoBase} --outDir dist/demo --host 127.0.0.1 --port ${port + 1} --strictPort`,
    env: { VITE_DEMO: 'true' },
    url: demoURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  }],
});
