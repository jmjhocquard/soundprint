import { defineConfig, devices } from '@playwright/test';

const PORT = 4352;

/** Runs against the production build, served under the same subpath as GitHub Pages. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 5,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.SITE_URL ?? `http://localhost:${PORT}/soundprint/`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } },
      testMatch: 'responsive.spec.ts',
    },
  ],
  ...(process.env.SITE_URL
    ? {}
    : {
        webServer: {
          command: `pnpm exec vite preview --port ${PORT} --strictPort`,
          url: `http://localhost:${PORT}/soundprint/`,
        },
      }),
});
