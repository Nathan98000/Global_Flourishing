// The six Phase 4 journeys (§2.11), against the production build served
// by vite preview with the synthetic fixture tier in dist/data — no API
// process anywhere, which is itself the point of journey 6.
//
// Run `make web-fixtures` first (CI does; `pnpm e2e` will fail loudly
// without it because the build copies public/data into dist).

import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
  },
  // WebKit (Safari's engine) runs the two phone journeys only — touch
  // targets, since it draws native selects its own way (H5), and tapped
  // cards (ADR-0034); the rest is Chromium's.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      grep: /1[56] — on a phone/,
    },
  ],
  webServer: {
    command: 'pnpm build && pnpm preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
  },
})
