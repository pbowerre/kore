import { defineConfig, devices } from '@playwright/test';
import path from 'path';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../.env'));
} catch (e) {
  // If .env is missing or already loaded
}

export default defineConfig({
  testDir: path.resolve(import.meta.dirname, 'specs'),
  timeout: 30000,
  expect: {
    timeout: 5000,
  },
  fullyParallel: false,
  workers: 1, // Rate-limit testing requires serial ordering
  retries: 0,
  globalSetup: path.resolve(import.meta.dirname, 'global-setup.ts'),
  globalTeardown: path.resolve(import.meta.dirname, 'global-teardown.ts'),
  use: {
    // NOTE: baseURL MUST be localhost or 127.0.0.1 (treated by browsers as a secure context for Secure cookies), never a LAN IP (where plain HTTP drops Secure cookies).
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:5173',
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
