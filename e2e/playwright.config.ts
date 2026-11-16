import { defineConfig, devices } from '@playwright/test';
import path from 'path';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../.env'));
} catch (e) {
  // If .env is missing or already loaded
}

export default defineConfig({
  testDir: './specs',
  timeout: 30000,
  expect: {
    timeout: 5000,
  },
  fullyParallel: false,
  workers: 1, // Rate-limit testing requires serial ordering
  retries: 1,
  globalSetup: './global-setup.ts',
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    headless: true,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
