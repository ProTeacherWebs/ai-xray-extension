import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60000,
  retries: 0,
  workers: 1,
  use: {
    viewport: { width: 1280, height: 860 },
  },
  reporter: [['list']],
});
