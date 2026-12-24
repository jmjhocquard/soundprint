import { test as base, expect, type Page } from '@playwright/test';
import { encodeWav, sine } from '../tests/support/wav.ts';

/** Opens the app and fails any test that leaves something in the console. */
export const test = base.extend<{ app: Page }>({
  app: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('requestfailed', (request) => {
      if (!request.url().startsWith('blob:')) problems.push(`Failed request: ${request.url()}`);
    });
    await page.goto('./');
    await expect(poster(page)).toBeVisible();
    await use(page);
    expect(problems).toEqual([]);
  },
});

export { expect };

export const poster = (page: Page) => page.locator('.sheet').getByRole('img');
export const posterMarkup = (page: Page) => poster(page).innerHTML();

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
  await page.getByRole('button', { name: 'Choose audio' }).click();
  await (await picker).setFiles(file);
}
