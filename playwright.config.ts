import { defineConfig, devices } from '@playwright/test';

const PORT = 4352;
const desktop = { viewport: { width: 1440, height: 900 } };

/** Runs against the production build, served under the same subpath as GitHub Pages. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  // Every test opens the app, which renders and measures 46 seconds of sound first.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: process.env.SITE_URL ?? `http://localhost:${PORT}/soundprint/`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...desktop } },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        ...desktop,
        // Firefox opens a WebP in a new tab after saving it, and then reports no download.
        launchOptions: {
          firefoxUserPrefs: { 'browser.download.viewableInternally.enabledTypes': '' },
        },
      },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'], ...desktop } },
    {
      name: 'phone',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } },
      testMatch: [
        'studio.spec.ts',
        'studio-controls.spec.ts',
        'studio-sheet.spec.ts',
        'studio-inspector.spec.ts',
        'studio-sound.spec.ts',
        'studio-import.spec.ts',
        'studio-playback.spec.ts',
        'studio-links.spec.ts',
        'studio-steering.spec.ts',
        'studio-fonts.spec.ts',
        'studio-colour.spec.ts',
        'studio-layout.spec.ts',
        'studio-presets.spec.ts',
        'studio-documents.spec.ts',
        'studio-series.spec.ts',
        'studio-shell.spec.ts',
        'studio-panels.spec.ts',
        'studio-own-presets.spec.ts',
        'studio-motion.spec.ts',
        'studio-export.spec.ts',
      ],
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
