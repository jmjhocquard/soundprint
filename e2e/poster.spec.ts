import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { choose, expect, poster, posterMarkup, test, toneFile } from './app.ts';

async function save(page: Page, button: 'Export PNG' | 'Export SVG') {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: button }).click();
  const file = await pending;
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

/** Width and height from the PNG header. */
function pngSize(bytes: Buffer) {
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

const SHAPES = [
  { shape: '1:1', size: [3000, 3000] },
  { shape: '4:5', size: [2400, 3000] },
  { shape: '2:3', size: [2000, 3000] },
  { shape: '16:9', size: [3000, 1688] },
];

for (const { shape, size } of SHAPES) {
  test(`exports ${shape} at full size, with the PNG matching the SVG`, async ({ app }) => {
    test.slow();
    await app.getByRole('radio', { name: shape, exact: true }).click();
    for (const layout of ['Line', 'Disc', 'Bars']) {
      await app.getByRole('radio', { name: layout }).click();
      const png = await save(app, 'Export PNG');
      expect(png.name).toBe(`ballast-${layout.toLowerCase()}.png`);
      expect(pngSize(png.bytes)).toEqual(size);
      const svg = await save(app, 'Export SVG');
      expect(svg.name).toBe(`ballast-${layout.toLowerCase()}.svg`);

      const report = await compareImages(app, png.bytes, svg.bytes);
      expect(report.colours).toBeGreaterThan(2);
      expect(report.differing).toBeLessThan(0.005);
    }
  });
}

/** Rasterises both files at the same small size and counts pixels that disagree. */
function compareImages(page: Page, png: Buffer, svg: Buffer) {
  return page.evaluate(
    async ([pngData, svgData]) => {
      const read = async (type: string, base64 = '') => {
        const image = new Image();
        image.src = `data:${type};base64,${base64}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 600;
        canvas.height = 600;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('No canvas.');
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, 600, 600);
        return context.getImageData(0, 0, 600, 600).data;
      };
      const a = await read('image/png', pngData);
      const b = await read('image/svg+xml', svgData);
      const colours = new Set<number>();
      let differing = 0;
      for (let i = 0; i < a.length; i += 4) {
        const [r = 0, g = 0, blue = 0] = [a[i], a[i + 1], a[i + 2]];
        colours.add((r << 16) | (g << 8) | blue);
        const gap =
          Math.abs(r - (b[i] ?? 0)) +
          Math.abs(g - (b[i + 1] ?? 0)) +
          Math.abs(blue - (b[i + 2] ?? 0));
        if (gap > 180) differing++;
      }
      return { colours: colours.size, differing: differing / (a.length / 4) };
    },
    [png.toString('base64'), svg.toString('base64')],
  );
}

for (const [size, expected] of [
  ['1200', [960, 1200]],
  ['2000', [1600, 2000]],
] as const) {
  test(`exports a ${size} px PNG`, async ({ app }) => {
    await app.getByRole('radio', { name: `${size} px` }).click();
    const png = await save(app, 'Export PNG');
    expect(pngSize(png.bytes)).toEqual([...expected]);
    await expect(app.getByText(`${expected[0]} × ${expected[1]} px`)).toBeVisible();
  });
}

test('exports a well formed SVG with outlined type and escaped text', async ({ app }) => {
  await app.getByLabel('Title').fill('R&B <"live">');
  const svg = await save(app, 'Export SVG');
  const text = svg.bytes.toString();
  expect(svg.name).toBe('r-b-live-line.svg');
  expect(text).not.toContain('<text');
  const parsed = await app.evaluate((source) => {
    const xml = new DOMParser().parseFromString(source, 'image/svg+xml');
    return {
      error: xml.querySelector('parsererror')?.textContent ?? null,
      title: xml.querySelector('title')?.textContent,
      paths: xml.querySelectorAll('path').length,
    };
  }, text);
  expect(parsed.error).toBeNull();
  expect(parsed.title).toBe('R&B <"live">');
  expect(parsed.paths).toBeGreaterThan(3);
});

test('says so when a title needs a system font', async ({ app }) => {
  await app.getByLabel('Title').fill('Ночной автобус');
  await expect(app.getByText("aren't in the poster fonts")).toBeVisible();
  expect((await save(app, 'Export SVG')).bytes.toString()).toContain('Ночной автобус</text>');
  await app.getByLabel('Title').fill('Night bus');
  await expect(app.getByText("aren't in the poster fonts")).toBeHidden();
});

test('reports a PNG the browser could not make', async ({ app }) => {
  await app.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = (callback: BlobCallback) => callback(null);
  });
  await app.getByRole('button', { name: 'Export PNG' }).click();
  await expect(app.getByText("The PNG didn't export")).toBeVisible();
});

test('every control redraws the poster', async ({ app }) => {
  const seen = new Set([await posterMarkup(app)]);
  const changed = async () => {
    const markup = await posterMarkup(app);
    expect(seen.has(markup)).toBe(false);
    seen.add(markup);
  };
  await app.getByLabel('Title').fill('Changed');
  await changed();
  for (const name of ['Disc', 'Bars', 'Cobalt', '16:9']) {
    await app.getByRole('radio', { name }).click();
    await changed();
  }
  await expect(app.getByText('96 slices')).toBeVisible();
  await app.getByRole('slider', { name: 'Detail' }).focus();
  await app.keyboard.press('ArrowRight');
  await expect(app.getByText('128 slices')).toBeVisible();
  await changed();
});

test('works from the keyboard', async ({ app }) => {
  await app.getByRole('radio', { name: 'Line' }).focus();
  await app.keyboard.press('ArrowRight');
  await expect(app.getByRole('radio', { name: 'Disc' })).toBeChecked();
  await expect(app.getByRole('radio', { name: 'Disc' })).toBeFocused();
  await app.keyboard.press('Tab');
  await expect(app.getByRole('radio', { name: 'Acid' })).toBeFocused();
  await app.keyboard.press('ArrowRight');
  await expect(app.getByRole('radio', { name: 'Night' })).toBeChecked();
  await app.getByRole('slider', { name: 'Detail' }).focus();
  await app.keyboard.press('End');
  await expect(app.getByRole('slider', { name: 'Detail' })).toHaveAttribute(
    'aria-valuetext',
    '1152 slices',
  );
});

test('reset returns to the opening poster', async ({ app }) => {
  const opening = await posterMarkup(app);
  await choose(app, toneFile());
  await expect(poster(app)).toHaveAccessibleName(/^tone\./);
  await app.getByLabel('Title').fill('Something else');
  for (const name of ['Bars', 'Pink stock', '2:3', '1200 px']) {
    await app.getByRole('radio', { name }).click();
  }
  await app.getByRole('slider', { name: 'Detail' }).press('Home');
  expect(await posterMarkup(app)).not.toBe(opening);

  await app.getByRole('button', { name: 'Reset' }).click();
  expect(await posterMarkup(app)).toBe(opening);
  await expect(app.getByLabel('Title')).toHaveValue('Ballast');
  for (const name of ['Line', 'Acid', '4:5', '3000 px']) {
    await expect(app.getByRole('radio', { name, exact: true })).toBeChecked();
  }
  await expect(app.getByRole('button', { name: 'Use demo' })).toHaveCount(0);
});
