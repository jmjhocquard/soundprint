import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import type { Doc } from '../src/doc/types.ts';
import type { Part } from '../src/studio/fields.tsx';
import { COMPACT } from '../src/studio/shell.ts';

/** What the browser itself says in the console, about nothing this app did wrong. */
const BROWSER_NOTES = [
  // Firefox, whenever a page hands a file to the person.
  /microtask/i,
  // Firefox gives this advice when an open popup stays beside its button while the settings scroll.
  /appears to use a scroll-linked positioning effect/,
  // Firefox, about small faults in a table of a font, which it puts right by itself.
  /downloadable font: [\w/]{3,4}: /,
];

/**
 * Firefox, about a page that is left while it still keeps something. For tests
 * that leave on purpose: what was not kept yet is in the note the page leaves.
 */
export const LEFT_EARLY =
  /IndexedDB transaction that was not yet complete has been aborted due to page navigation/;

/** Where the studio is, seen from the address of the site. */
export const HOME = './';

interface Fixtures {
  /** The studio, open on its first sheet. Fails any test that leaves a problem in the console. */
  studio: Page;
  /** Console messages a test expects. */
  expected: RegExp[];
  /** The one that is open at the start on a small screen, where they do not all fit. */
  panel: PanelName;
}

export type PanelName = 'Presets' | 'Settings' | 'Layers' | 'Sound';

/** Opens a panel. In a wide window only the presets and the layers take turns. */
export async function openPanel(page: Page, name: PanelName): Promise<void> {
  const dock = page.getByRole('navigation', { name: 'Panels' });
  if (!(await page.evaluate((query) => matchMedia(query).matches, COMPACT))) {
    if (name === 'Presets' || name === 'Layers') await page.getByRole('tab', { name }).click();
    return;
  }
  const button = dock.getByRole('button', { name });
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/** Opens a part of the settings, such as those for the colours of what is selected. */
export async function openPart(page: Page, name: Part): Promise<void> {
  const tab = page
    .getByRole('complementary', { name: 'Settings' })
    .getByRole('tab', { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

export const test = base.extend<Fixtures>({
  expected: [[], { option: true }],
  panel: ['Settings', { option: true }],
  studio: async ({ page, expected, panel }, use) => {
    const problems: string[] = [];
    const add = (text: string) => {
      if (![...BROWSER_NOTES, ...expected].some((known) => known.test(text))) problems.push(text);
    };
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) add(message.text());
    });
    page.on('pageerror', (error) => add(error.message));
    // A reload breaks off what is still on its way, which counts as a failure. Nothing else may.
    let reloading = false;
    const reload = page.reload.bind(page);
    page.reload = async (options) => {
      reloading = true;
      try {
        return await reload(options);
      } finally {
        reloading = false;
      }
    };
    page.on('requestfailed', (request) => {
      const brokenOff = reloading && /ABORTED/.test(request.failure()?.errorText ?? '');
      if (!brokenOff && !request.url().startsWith('blob:')) {
        add(`Failed request: ${request.url()}`);
      }
    });
    await page.goto(HOME);
    await settled(page);
    // Beside the settings there is room for the layers too, which most tests look at.
    if (!(await page.evaluate((query) => matchMedia(query).matches, COMPACT))) {
      await openPanel(page, 'Layers');
    }
    await openPanel(page, panel);
    await settled(page);
    await use(page);
    expect(problems).toEqual([]);
  },
});

export { expect };

export const stage = (page: Page) => page.getByRole('application', { name: 'Sheet' });

/** Waits until fonts, sound and artwork are there and the sheet has been painted. */
export async function settled(page: Page): Promise<void> {
  await expect(page.locator('.desk-canvas')).toHaveAttribute('data-drawn', 'true');
  await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 });
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export const middle = ({ x, y, width, height }: Rect) => [x + width / 2, y + height / 2] as const;

/** Where every selected object is on the screen, by its name in the document. */
export async function selected(page: Page): Promise<Record<string, Rect>> {
  return page.locator('.mark-selected').evaluateAll((marks) =>
    Object.fromEntries(
      marks.map((mark) => {
        const { x, y, width, height } = mark.getBoundingClientRect();
        return [mark.getAttribute('data-id') as string, { x, y, width, height }];
      }),
    ),
  );
}

/** Where every object on the sheet is. Leaves nothing selected. */
export async function objects(page: Page): Promise<Record<string, Rect>> {
  await stage(page).focus();
  await page.keyboard.press('ControlOrMeta+a');
  const all = await selected(page);
  await page.keyboard.press('Escape');
  return all;
}

/** Drags with whatever a person has on this device: a mouse, or one finger. */
export async function drag(
  page: Page,
  from: readonly [number, number],
  to: readonly [number, number],
  { touch = false, steps = 6 } = {},
): Promise<void> {
  const at = (i: number) =>
    [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps] as const;
  if (!touch) {
    await page.mouse.move(...from);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) await page.mouse.move(...at(i));
    await page.mouse.up();
    return;
  }
  const session = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', i: number) => {
    const [x, y] = at(i);
    return session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
  };
  await send('touchStart', 0);
  for (let i = 1; i <= steps; i++) await send('touchMove', i);
  await send('touchEnd', steps);
  await session.detach();
}

export interface Saved {
  name: string;
  bytes: Buffer;
}

/** The file that a press of a button hands over. */
export const kept = async (page: Page, press: () => Promise<void>): Promise<Saved> => {
  const pending = page.waitForEvent('download');
  await press();
  const file = await pending;
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
};

/** Saves the sheet from the panel that exports it. A file made of pixels is the smallest on offer. */
export async function exportAs(
  page: Page,
  kind: 'PDF' | 'SVG' | 'PNG' | 'JPEG' | 'WebP',
): Promise<Saved> {
  const panel = page.getByRole('dialog', { name: 'Export' });
  if (!(await panel.isVisible())) await page.getByRole('button', { name: 'Export' }).click();
  await panel.getByRole('radio', { name: kind, exact: true }).click();
  if (kind !== 'PDF' && kind !== 'SVG') {
    await panel.getByRole('combobox', { name: 'Size' }).click();
    await page.getByRole('option').first().click();
    await expect(page.getByRole('listbox')).toBeHidden();
  }
  const file = await kept(page, () => panel.getByRole('button', { name: `Save ${kind}` }).click());
  await expect(panel.getByText(`Saved ${file.name}`)).toBeVisible();
  return file;
}

export async function saveDocument(page: Page): Promise<Saved> {
  await stage(page).focus();
  return kept(page, () => page.keyboard.press('ControlOrMeta+s'));
}

/** The document in a saved file, whether or not anything is packed with it. */
export function documentIn({ bytes }: Saved): Doc {
  const raw = JSON.parse(bytes.toString());
  return raw.document ?? raw;
}

/** The same browser as somebody else has it, where nothing was ever kept. */
export async function asSomebodyElse(page: Page, panel: PanelName = 'Settings'): Promise<void> {
  const studio = page.url();
  // From another page of the site, because an open studio holds on to its storage.
  await page.goto(new URL('favicon.svg', studio).href);
  await page.evaluate(async () => {
    localStorage.clear();
    sessionStorage.clear();
    const gone = (name: string) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
    for (const { name } of await indexedDB.databases()) if (name) await gone(name);
  });
  await page.goto(studio);
  await settled(page);
  await openPanel(page, panel);
}

export async function openDocument(page: Page, name: string, bytes: Buffer): Promise<void> {
  await page
    .getByLabel('Document file')
    .setInputFiles({ name, mimeType: 'application/json', buffer: bytes });
}

/** The file has been read and its sheet is there. Until then the sheet before it looks settled. */
export async function opened(page: Page, name: string): Promise<void> {
  await expect(page.getByText(`Opened ${name}.`)).toBeVisible({ timeout: 30_000 });
  await settled(page);
}

export const has = (program: string): boolean => {
  try {
    execFileSync('which', [program], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

/** The first page of a PDF, as Poppler draws it. */
export function pdfPicture(bytes: Buffer, longest = 2400): Buffer {
  const folder = mkdtempSync(join(tmpdir(), 'soundprint-'));
  try {
    writeFileSync(join(folder, 'sheet.pdf'), bytes);
    const flags = ['-png', '-singlefile', '-scale-to', String(longest)];
    execFileSync('pdftoppm', [...flags, join(folder, 'sheet.pdf'), join(folder, 'sheet')]);
    return readFileSync(join(folder, 'sheet.png'));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * How far each file is from the sheet on the screen: the mean difference
 * between matching cells of a coarse grid, from 0 to 1. Pixels are averaged
 * here, because browsers shrink pictures with filters of their own.
 */
export async function apart(
  page: Page,
  files: readonly { type: string; bytes: Buffer }[],
): Promise<number[]> {
  await settled(page);
  return page.evaluate(
    async (sources) => {
      const GRID = 80;
      const cells = (
        drawn: CanvasImageSource,
        [left, top, width, height]: readonly [number, number, number, number],
        [across, down]: readonly [number, number],
      ) => {
        const canvas = document.createElement('canvas');
        canvas.width = across;
        canvas.height = down;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('No canvas.');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, across, down);
        context.drawImage(drawn, left, top, width, height, 0, 0, across, down);
        const { data } = context.getImageData(0, 0, across, down);
        const sums = new Float64Array(GRID * GRID * 4);
        // Each pixel is shared between the cells it touches, by area.
        const shares = (size: number) =>
          Array.from({ length: size }, (_, i) => {
            const [from, to] = [(i / size) * GRID, ((i + 1) / size) * GRID];
            const parts: [number, number][] = [];
            for (let cell = Math.floor(from); cell < to && cell < GRID; cell++) {
              parts.push([cell, Math.min(to, cell + 1) - Math.max(from, cell)]);
            }
            return parts;
          });
        const columns = shares(across);
        shares(down).forEach((rows, y) => {
          for (const [row, tall] of rows) {
            columns.forEach((parts, x) => {
              for (const [column, wide] of parts) {
                const at = (row * GRID + column) * 4;
                for (let c = 0; c < 3; c++) {
                  sums[at + c] =
                    (sums[at + c] as number) +
                    tall * wide * (data[(y * across + x) * 4 + c] as number);
                }
                sums[at + 3] = (sums[at + 3] as number) + tall * wide;
              }
            });
          }
        });
        return sums;
      };
      const canvas = document.querySelector('.desk-canvas') as HTMLCanvasElement;
      const sheet = document.querySelector('.desk-sheet') as HTMLElement;
      const [a, b] = [canvas.getBoundingClientRect(), sheet.getBoundingClientRect()];
      const k = canvas.width / a.width;
      const crop = [(b.x - a.x) * k, (b.y - a.y) * k, b.width * k, b.height * k] as const;
      const size = [Math.round(crop[2]), Math.round(crop[3])] as const;
      const reference = cells(canvas, crop, size);
      const found: number[] = [];
      for (const { type, base64 } of sources) {
        const image = new Image();
        image.src = `data:${type};base64,${base64}`;
        await image.decode();
        const { naturalWidth: w, naturalHeight: h } = image;
        // An SVG has no pixels, so it is drawn large.
        const scale = type === 'image/png' ? 1 : 2000 / Math.max(w, h);
        const sums = cells(image, [0, 0, w, h], [Math.round(w * scale), Math.round(h * scale)]);
        let total = 0;
        for (let i = 0; i < sums.length; i += 4) {
          for (let c = 0; c < 3; c++) {
            const [one, two] = [sums, reference].map(
              (all) => (all[i + c] as number) / (all[i + 3] as number),
            ) as [number, number];
            total += Math.abs(one - two);
          }
        }
        found.push(total / (GRID * GRID * 3 * 255));
      }
      return found;
    },
    files.map(({ type, bytes }) => ({ type, base64: bytes.toString('base64') })),
  );
}
