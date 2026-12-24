import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  use: {
    baseURL: 'http://127.0.0.1:4110',
    channel: 'chrome',
    headless: true,
    trace: 'retain-on-failure',
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: 'node apps/api/dist/index.js',
    url: 'http://127.0.0.1:4110/api/health',
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      NODE_ENV: 'test',
      PORT: '4110',
      CORS_ORIGIN: 'http://127.0.0.1:4110',
      SERVE_WEB_DIST: 'true',
      AI_PROVIDER: 'mock',
      DEMO_BALL_INTERVAL_MS: '1000',
    },
  },
});
