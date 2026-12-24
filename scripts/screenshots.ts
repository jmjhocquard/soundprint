/**
 * Takes the README screenshots from a running copy of the app.
 * Usage: pnpm preview, then in another terminal: node scripts/screenshots.ts
 */
import { chromium } from '@playwright/test';

const url = process.env.SITE_URL ?? 'http://localhost:4332/soundprint/';
const browser = await chromium.launch();
for (const { name, width, height, scale } of [
  { name: 'desktop', width: 1440, height: 900, scale: 1 },
  { name: 'mobile', width: 390, height: 844, scale: 2 },
]) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.goto(url);
  await page.locator('.sheet svg').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `docs/screenshots/${name}.png` });
}
await browser.close();
