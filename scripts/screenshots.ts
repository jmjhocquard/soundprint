/**
 * Takes the pictures in docs/ from a running copy of the app. The artwork is saved through the
 * app's own Export panel, so it is exactly what a person gets.
 * Usage: pnpm preview, then in another terminal: node scripts/screenshots.ts
 */
import { readFile, writeFile } from 'node:fs/promises';
import { chromium, type Page } from '@playwright/test';

const url = process.env.SITE_URL ?? 'http://localhost:4332/soundprint/';

const SCREENS = [
  { name: 'desktop', width: 1440, height: 900, scale: 1, touch: false },
  { name: 'tablet', width: 768, height: 1024, scale: 1.5, touch: true },
  { name: 'mobile', width: 390, height: 844, scale: 2, touch: true },
];

const ARTWORK = [
  { family: 'Strata', preset: 'Headland', sound: 'Ballast' },
  { family: 'Orbit', preset: 'Run-out', sound: 'Tidewater' },
  { family: 'Raster', preset: 'Screenprint', sound: 'Ballast' },
  { family: 'Field', preset: 'Undertow', sound: 'Tidewater' },
  { family: 'Score', preset: 'Echoes', sound: 'Glasswork' },
  { family: 'Phase', preset: 'Knot', sound: 'Glasswork' },
];

const browser = await chromium.launch();

for (const { name, width, height, scale, touch } of SCREENS) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: scale,
    hasTouch: touch,
    isMobile: touch,
  });
  await page.goto(url);
  await drawn(page);
  await page.screenshot({ path: `docs/screenshots/${name}.png` });
  await page.close();
}

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url);
await drawn(page);
for (const { family, preset, sound } of ARTWORK) {
  await page.locator('.sound').click();
  await page.getByRole('menuitem', { name: new RegExp(`^${sound}`) }).click();
  await page.getByRole('img', { name: new RegExp(`from ${sound},`) }).waitFor();
  await page.getByRole('radio', { name: family, exact: true }).click();
  await page
    .getByRole('radiogroup', { name: /presets$/ })
    .getByRole('radio', { name: preset, exact: true })
    .click();
  await drawn(page);
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('radio', { name: /For a screen/ }).click();
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save PNG' }).click();
  const png = await readFile(await (await saved).path());
  await writeFile(`docs/artwork/${family.toLowerCase()}.png`, await shrink(page, png));
  await page.keyboard.press('Escape');
}
await browser.close();

/** The sheet is finished, and so are the preset pictures, which fade in once drawn. */
async function drawn(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      document.querySelector('main')?.getAttribute('aria-busy') === 'false' &&
      [...document.querySelectorAll<HTMLElement>('.thumb canvas')].every(
        ({ dataset }) => dataset.ready === 'true',
      ),
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() =>
    document.getAnimations().every(({ playState }) => playState !== 'running'),
  );
}

/** Small enough for the README, which shows them side by side. */
async function shrink(page: Page, png: Buffer): Promise<Buffer> {
  const base64 = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = Math.round((640 * image.height) / image.width);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas.');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  }, png.toString('base64'));
  return Buffer.from(base64, 'base64');
}
