import { defineConfig } from '@playwright/test'

/**
 * E2E suite: runs against the real compiled PWA (build-trip → vite preview)
 * plus the stage-5 sync relay, mirroring the per-stage "done when" checks
 * from plan2.md on a phone-sized viewport.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 1,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4273',
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: [
    {
      command:
        'npm run build-trip -- --trip=thailand-family-2026 && npm run preview -- --port 4273 --strictPort',
      url: 'http://localhost:4273',
      reuseExistingServer: true,
      timeout: 240_000,
    },
    {
      command: 'node sync-server/server.mjs --port=8798 --db=:memory:',
      url: 'http://localhost:8798/health',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
})
