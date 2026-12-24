import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, family, preset, settled, tab, test } from './app.ts';

type Kind = 'PDF' | 'SVG' | 'PNG';

async function save(page: Page, kind: Kind, option = new RegExp(`^${kind}`)) {
  const panel = page.getByRole('dialog', { name: 'Export' });
  if (!(await panel.isVisible())) await page.getByRole('button', { name: 'Export' }).click();
  await panel.getByRole('radio', { name: option }).first().click();
  const pending = page.waitForEvent('download');
  await panel.getByRole('button', { name: `Save ${kind}` }).click();
  const file = await pending;
  await expect(panel.getByText(`Saved ${file.suggestedFilename()}`)).toBeVisible();
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

/** Width, height and colour type from the PNG header. */
function pngHeader(bytes: Buffer) {
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/**
 * How far each file is from the stage: the mean colour difference between matching cells of a
 * coarse grid, from 0 to 1. Pixels are averaged here, because browsers shrink pictures with
 * filters of their own and fine lines come out different.
 */
function compare(page: Page, files: { type: string; bytes: Buffer }[]) {
  return page.evaluate(
    async (sources) => {
      const GRID = 80;
      const cells = (drawn: CanvasImageSource, width: number, height: number) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('No canvas.');
        context.drawImage(drawn, 0, 0, width, height);
        const { data } = context.getImageData(0, 0, width, height);
        // Each pixel is shared between the cells it touches, by area.
        const shares = (size: number) =>
          Array.from({ length: size }, (_, i) => {
            const [from, to] = [(i / size) * GRID, ((i + 1) / size) * GRID];
            const cell = Math.floor(from);
            const first = Math.min(1, (Math.min(to, cell + 1) - from) / (to - from));
            return { cell, first };
          });
        const [across, down] = [shares(width), shares(height)];
        const sums = new Float64Array(GRID * GRID * 4);
        down.forEach((row, y) => {
          across.forEach((column, x) => {
            for (const [j, tall] of [row.first, 1 - row.first].entries()) {
              for (const [i, wide] of [column.first, 1 - column.first].entries()) {
                const weight = tall * wide;
                if (weight < 1e-9) continue;
                const at = ((row.cell + j) * GRID + column.cell + i) * 4;
                for (let c = 0; c < 3; c++) {
                  sums[at + c] =
                    (sums[at + c] as number) + weight * (data[(y * width + x) * 4 + c] as number);
                }
                sums[at + 3] = (sums[at + 3] as number) + weight;
              }
            }
          });
        });
        return sums;
      };
      const stage = document.querySelector('.sheet canvas') as HTMLCanvasElement;
      const reference = cells(stage, stage.width, stage.height);
      const apart: number[] = [];
      for (const { type, base64 } of sources) {
        const image = new Image();
        image.src = `data:${type};base64,${base64}`;
        await image.decode();
        const scale = Math.min(1, 2000 / Math.max(image.width, image.height));
        // A PNG is read at its own size. An SVG has no pixels, so it is drawn large.
        const [width, height] =
          type === 'image/png'
            ? [image.width, image.height]
            : [Math.round(image.width * scale), Math.round(image.height * scale)];
        const found = cells(image, width, height);
        let total = 0;
        for (let i = 0; i < found.length; i += 4) {
          for (let c = 0; c < 3; c++) {
            const [a, b] = [found, reference].map(
              (sums) => (sums[i + c] as number) / (sums[i + 3] as number),
            ) as [number, number];
            total += Math.abs(a - b);
          }
        }
        apart.push(total / (GRID * GRID * 3 * 255));
      }
      return apart;
    },
    files.map(({ type, bytes }) => ({ type, base64: bytes.toString('base64') })),
  );
}

// Every family, format and orientation appears at least once.
const SHEETS = [
  { name: 'Strata', slug: 'headland', format: /^Square/, landscape: false, size: [4000, 4000] },
  { name: 'Orbit', slug: 'runout', format: /^4:5/, landscape: true, size: [4000, 3200] },
  { name: 'Raster', slug: 'screenprint', format: /^5:7/, landscape: false, size: [2857, 4000] },
  { name: 'Field', slug: 'undertow', format: /^A3/, landscape: true, size: [4000, 2829] },
  { name: 'Score', slug: 'echoes', format: /^2:3/, landscape: false, size: [2667, 4000] },
  { name: 'Phase', slug: 'knot', format: /^9:16/, landscape: true, size: [4000, 2250] },
];

for (const { name, slug, format, landscape, size } of SHEETS) {
  test(`exports ${name} as the stage shows it, in ${size.join(' by ')}`, async ({ app }) => {
    await family(app, name);
    await tab(app, 'Sheet');
    await app.getByRole('radio', { name: format }).click();
    if (landscape) await app.getByRole('radio', { name: 'Landscape' }).click();
    await settled(app);
    const png = await save(app, 'PNG', /For most uses/);
    expect(png.name).toBe(`ballast-${slug}.png`);
    expect(pngHeader(png.bytes)).toEqual({ width: size[0], height: size[1] });
    const svg = await save(app, 'SVG');
    expect(svg.name).toBe(`ballast-${slug}.svg`);
    const files = [
      { type: 'image/png', bytes: png.bytes },
      { type: 'image/svg+xml', bytes: svg.bytes },
    ];
    const same = await compare(app, files);
    // The same files against a slightly different sheet, to show the measure can tell.
    await app.keyboard.press('Escape');
    await app.getByRole('button', { name: 'New variation' }).click();
    await settled(app);
    const other = await compare(app, files);
    for (const [i, apart] of same.entries()) {
      expect(apart).toBeLessThan(0.01);
      expect(other[i]).toBeGreaterThan(apart * 2);
    }
    await app.getByRole('button', { name: 'Undo' }).click();
    await settled(app);
    const pdf = await save(app, 'PDF');
    expect(pdf.name).toBe(`ballast-${slug}.pdf`);
    expect(pdf.bytes.subarray(0, 8).toString()).toBe('%PDF-1.4');
  });
}

// Inks mix with coloured paper too, and lines of several widths must not darken where they cross.
for (const [name, look] of [
  ['Raster', 'Screenprint'],
  ['Strata', 'Longshore'],
] as const) {
  for (const paper of ['Marigold', 'Safety orange']) {
    test(`overprints ${look} on ${paper} the same on the stage and in files`, async ({ app }) => {
      await family(app, name);
      await preset(app, look);
      await tab(app, 'Colour');
      await app.getByRole('radio', { name: paper }).click();
      const overprint = app.getByRole('switch', { name: 'Overprint' });
      if (!(await overprint.isChecked())) await overprint.click();
      await settled(app);
      const files = [
        { type: 'image/png', bytes: (await save(app, 'PNG', /For a screen/)).bytes },
        { type: 'image/svg+xml', bytes: (await save(app, 'SVG')).bytes },
      ];
      for (const apart of await compare(app, files)) expect(apart).toBeLessThan(0.006);
      // Without overprint the sheet is measurably different, so the check above means something.
      await app.keyboard.press('Escape');
      await overprint.click();
      await settled(app);
      const plain = await compare(app, files);
      if (look === 'Screenprint') for (const apart of plain) expect(apart).toBeGreaterThan(0.01);
    });
  }
}

test('exports the largest PNG', async ({ app }) => {
  const png = await save(app, 'PNG', /large print/);
  expect(pngHeader(png.bytes)).toEqual({ width: 4800, height: 6000 });
  const [apart] = await compare(app, [{ type: 'image/png', bytes: png.bytes }]);
  expect(apart).toBeLessThan(0.01);
});

test('leaves the paper transparent when asked', async ({ app }) => {
  await app.getByRole('button', { name: 'Export' }).click();
  await app.getByRole('switch', { name: 'Leave out the paper' }).click();
  const png = await save(app, 'PNG', /For a screen/);
  const alpha = await app.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas.');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let clear = 0;
    let solid = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] === 0) clear++;
      else if (data[i] === 255) solid++;
    }
    return { clear: clear / (data.length / 4), solid: solid / (data.length / 4) };
  }, png.bytes.toString('base64'));
  expect(alpha.clear).toBeGreaterThan(0.2);
  expect(alpha.solid).toBeGreaterThan(0.2);
  const svg = await save(app, 'SVG');
  expect(svg.bytes.toString()).not.toContain('id="paper"');
});

test('exports a well formed SVG with outlined type and escaped text', async ({ app }) => {
  await tab(app, 'Words');
  await app.getByRole('textbox', { name: 'Title', exact: true }).fill('R&B <"live">');
  const svg = await save(app, 'SVG');
  const text = svg.bytes.toString();
  expect(svg.name).toBe('r-b-live-headland.svg');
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

test('says so when words need a system font, and keeps them out of a PDF', async ({ app }) => {
  await tab(app, 'Words');
  const title = app.getByRole('textbox', { name: 'Title', exact: true });
  await title.fill('Ночной автобус');
  const svg = await save(app, 'SVG');
  // On two lines, because that prints larger.
  for (const word of ['НОЧНОЙ', 'АВТОБУС']) {
    expect(svg.bytes.toString()).toContain(`${word}</text>`);
  }
  await expect(app.getByText('as live text in a system font')).toBeVisible();
  await app.getByRole('radio', { name: /^PDF/ }).click();
  await expect(app.getByText('cannot go in a PDF')).toBeVisible();
  await expect(app.getByRole('button', { name: 'Save PDF' })).toBeDisabled();
  await app.keyboard.press('Escape');
  await title.fill('Night bus');
  await app.getByRole('button', { name: 'Export' }).click();
  await app.getByRole('radio', { name: /^PDF/ }).click();
  await expect(app.getByText('cannot go in a PDF')).toHaveCount(0);
  await expect(app.getByRole('button', { name: 'Save PDF' })).toBeEnabled();
});

test('reports a PNG the browser could not make', async ({ app }) => {
  await app.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = (callback: BlobCallback) => callback(null);
  });
  await app.getByRole('button', { name: 'Export' }).click();
  await app.getByRole('radio', { name: /large print/ }).click();
  await app.getByRole('button', { name: 'Save PNG' }).click();
  await expect(app.getByText('cannot make a PNG that large')).toBeVisible();
});

test('reports a canvas that stays blank past the browser limit', async ({ app }) => {
  await app.evaluate(() => {
    const read = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function (...args) {
      const found = read.apply(this, args);
      if (this.canvas.width >= 4000) found.data.fill(0);
      return found;
    };
  });
  await app.getByRole('button', { name: 'Export' }).click();
  await app.getByRole('radio', { name: /large print/ }).click();
  await app.getByRole('button', { name: 'Save PNG' }).click();
  await expect(app.getByText('cannot make a PNG that large')).toBeVisible();
});

test('makes one file at a time, even when the type changes meanwhile', async ({ app }) => {
  let downloads = 0;
  app.on('download', () => downloads++);
  // Holds the encoder back, so there is time to be impatient.
  await app.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      setTimeout(() => encode.apply(this, args), 1500);
    };
  });
  await app.getByRole('button', { name: 'Export' }).click();
  const panel = app.getByRole('dialog', { name: 'Export' });
  await panel.getByRole('button', { name: 'Save PNG' }).click();
  await panel.getByRole('radio', { name: /For a screen/ }).click();
  await expect(panel.getByRole('button', { name: 'Save PNG' })).toBeDisabled();
  await app.keyboard.press('Escape');
  await app.getByRole('button', { name: 'Export' }).click();
  await expect(panel.getByRole('button', { name: 'Save PNG' })).toBeDisabled();
  await expect(panel.getByRole('status')).toContainText('Saved');
  await expect(panel.getByRole('button', { name: 'Save PNG' })).toBeEnabled();
  expect(downloads).toBe(1);
});
