import { test as base, expect, type Page } from '@playwright/test';
import { encodeWav, sine } from '../tests/support/wav.ts';

/** What the browser itself says in the console, about nothing this app did wrong. */
const BROWSER_NOTES = [
  // Firefox, whenever a page hands a file to the person.
  /microtask/i,
];

interface Fixtures {
  /** The app, open on its first sheet. Fails any test that leaves a problem in the console. */
  app: Page;
  /** Console messages a test expects. */
  expected: RegExp[];
}

export const test = base.extend<Fixtures>({
  expected: [[], { option: true }],
  app: async ({ page, expected }, use) => {
    const problems: string[] = [];
    const add = (text: string) => {
      if (![...BROWSER_NOTES, ...expected].some((known) => known.test(text))) problems.push(text);
    };
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) add(message.text());
    });
    page.on('pageerror', (error) => add(error.message));
    page.on('requestfailed', (request) => {
      if (!request.url().startsWith('blob:')) add(`Failed request: ${request.url()}`);
    });
    await page.goto('./');
    await settled(page);
    await use(page);
    expect(problems).toEqual([]);
  },
});

export { expect };

export const sheet = (page: Page) => page.locator('.sheet').getByRole('img');

/** Waits until the sheet on screen is the one the settings ask for. */
export async function settled(page: Page): Promise<void> {
  await expect(sheet(page)).not.toHaveAccessibleName('The sheet is being drawn');
  await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false');
}

/** A fingerprint of every pixel on the stage. */
export async function picture(page: Page): Promise<string> {
  await settled(page);
  return page.locator('.sheet canvas').evaluate(async (element) => {
    const { width, height } = element as HTMLCanvasElement;
    // A copy, because reading a canvas back changes how browsers draw it afterwards.
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    const context = copy.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('No canvas.');
    context.drawImage(element as HTMLCanvasElement, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    const hash = await crypto.subtle.digest('SHA-256', data);
    return `${width}x${height} ${Array.from(new Uint8Array(hash).slice(0, 8)).join('-')}`;
  });
}

export const tab = (page: Page, name: string) =>
  page.getByRole('tab', { name, exact: true }).click();

/** Families and presets are always open on wide screens and a tab on small ones. */
export async function openLibrary(page: Page): Promise<void> {
  const look = page.getByRole('tab', { name: 'Look', exact: true });
  if (await look.isVisible()) await look.click();
}
export const family = (page: Page, name: string) =>
  page.getByRole('radiogroup', { name: 'Artwork family' }).getByRole('radio', { name }).click();
export const preset = (page: Page, name: string) =>
  page
    .getByRole('radiogroup', { name: /presets$/ })
    .getByRole('radio', { name })
    .click();

export async function setNumber(page: Page, label: string, value: number): Promise<void> {
  const field = page.getByRole('textbox', { name: `${label}, exact value` });
  await field.fill(String(value));
  await field.press('Tab');
}

export interface Upload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export const wavFile = (name: string, channels: Float32Array[], rate: number): Upload => ({
  name,
  mimeType: 'audio/wav',
  buffer: Buffer.from(encodeWav(channels, rate)),
});

export const toneFile = (name = 'tone.wav') => wavFile(name, [sine(2, 44_100, 440, 0.5)], 44_100);

export async function choose(page: Page, file: Upload | string): Promise<void> {
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open audio' }).click();
  await (await picker).setFiles(file);
}
