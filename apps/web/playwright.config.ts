import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 60_000,
  globalSetup: './e2e/global-setup.ts',
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000', trace: 'off', browserName: 'chromium', launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {} },
  // Runs against a production build. DEV_TOOLS/SANDBOX_PAYMENTS enable local-only helpers (never set them in a deployment).
  webServer: { command: 'pnpm build && DEV_TOOLS=true SANDBOX_PAYMENTS=true pnpm start', url: 'http://localhost:3000/api/health', reuseExistingServer: true, timeout: 300_000 },
});
