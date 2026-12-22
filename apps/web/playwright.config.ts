import { defineConfig } from '@playwright/test'

/** The production build, served by `vite preview`: `pnpm test` builds it first. */
export default defineConfig({
  testDir: 'tests',
  timeout: 30_000,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4180',
    trace: 'retain-on-failure',
    // A browser other than Playwright's own, where that one can't be downloaded.
    launchOptions: { executablePath: process.env.CUE_CHROMIUM || undefined }
  },
  webServer: { command: 'pnpm exec vite preview --port 4180 --strictPort', url: 'http://localhost:4180', reuseExistingServer: true }
})
