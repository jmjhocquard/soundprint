import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { build } from 'vite';
import type { Harness } from './output/harness.ts';
import { SCENES } from './output/scenes.ts';

/**
 * Canvas, PNG, SVG and PDF are written by different code. Here each of them
 * draws the same awkward scenes, and the pixels are compared.
 */
declare const harness: Harness;

const SIZE = 600;
const NAMES = Object.keys(SCENES);
let script = '';

test.beforeAll(async () => {
  const made = await build({
    ...{ configFile: false, logLevel: 'error' },
    build: {
      ...{ write: false, minify: false, target: 'es2023' },
      lib: {
        entry: fileURLToPath(new URL('./output/harness.ts', import.meta.url)),
        ...{ formats: ['iife'], name: 'unused' },
      },
    },
  });
  const [bundle] = Array.isArray(made) ? made : [made];
  if (!bundle || !('output' in bundle)) throw new Error('The harness was not built.');
  script = bundle.output[0].code;
});

const open = async (page: Page) => {
  await page.goto('about:blank');
  await page.addScriptTag({ content: script });
};

const has = (program: string) => {
  try {
    execFileSync('which', [program], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

/** Pictures and textures are scaled by each program in its own way. */
const soft = (name: string) => /picture|texture/.test(name);

for (const name of NAMES) {
  test(`SVG and PNG agree with the canvas: ${name}`, async ({ page, browserName }) => {
    await open(page);
    // WebKit softens the edges of an SVG otherwise than those on a canvas, which shows where inks mix.
    const edges = browserName === 'chromium' ? 0.002 : /holes/.test(name) ? 0.02 : 0.012;
    const svg = await page.evaluate(([n, size]) => harness.svg(n, size), [name, SIZE] as const);
    expect.soft(svg.far, 'pixels of the SVG that differ').toBeLessThan(soft(name) ? 0.025 : edges);
    expect.soft(svg.mean, 'mean difference of the SVG').toBeLessThan(soft(name) ? 4 : 1.2);
    const png = await page.evaluate(([n, size]) => harness.png(n, size), [name, SIZE] as const);
    expect(png.far, 'pixels of the PNG that differ').toBeLessThan(0.0005);
    expect(png.mean, 'mean difference of the PNG').toBeLessThan(0.3);
  });

  test(`PDF agrees with the canvas: ${name}`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'The PDF is drawn by the same program everywhere.');
    test.skip(!has('pdftoppm'), 'Needs pdftoppm from Poppler.');
    await open(page);
    const folder = mkdtempSync(join(tmpdir(), 'soundprint-'));
    try {
      const pdf = await page.evaluate((n) => harness.pdf(n), name);
      const from = join(folder, 'scene.pdf');
      writeFileSync(from, Buffer.from(pdf, 'base64'));
      if (has('qpdf')) execFileSync('qpdf', ['--check', from], { stdio: 'pipe' });
      // Drawn larger and scaled down, or the comparison is about how Poppler softens edges.
      const size = String(SIZE * 4);
      const flags = ['-png', '-singlefile', '-scale-to-x', size, '-scale-to-y', size];
      execFileSync('pdftoppm', [...flags, from, join(folder, 'scene')]);
      const drawn = readFileSync(join(folder, 'scene.png')).toString('base64');
      const result = await page.evaluate(([n, side, file]) => harness.file(n, side, file), [
        name,
        SIZE,
        drawn,
      ] as const);
      // Where many inks cross, softened edges mix a little differently.
      const most = soft(name) ? 0.045 : /holes/.test(name) ? 0.025 : 0.01;
      expect.soft(result.far, 'pixels that differ').toBeLessThan(most);
      expect(result.mean, 'mean difference').toBeLessThan(soft(name) ? 4 : 1.6);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
}
