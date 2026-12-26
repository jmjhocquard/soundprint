import type { Page } from '@playwright/test';
import type { Doc } from '../src/doc/types.ts';
import { encodeWav, sine } from '../tests/support/wav.ts';
import { documentIn, expect, openPanel, saveDocument, settled } from './studio.ts';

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

/** Where the sound is chosen and cut. */
export const bar = (page: Page) => page.getByRole('region', { name: 'Passage', exact: true });
/** Where it is heard. */
export const player = (page: Page) => page.getByRole('region', { name: 'Playback', exact: true });
export const choice = (page: Page, name: string) =>
  bar(page).getByRole('button', { name: `Sound: ${name}` });

export const documentOf = async (page: Page): Promise<Doc> => documentIn(await saveDocument(page));

/** Seconds, as the player shows them. */
export const clock = async (page: Page) => {
  const said = (await player(page).locator('.clock span').first().textContent()) ?? '';
  const [minutes = 0, seconds = 0] = said.split(':').map(Number);
  return minutes * 60 + seconds;
};

/** Through the menu, as a person does it. A phone shows the sound in a panel of its own, which stays open. */
export async function openAudio(page: Page, file: Upload | string): Promise<void> {
  await openPanel(page, 'Sound');
  await bar(page)
    .getByRole('button', { name: /^Sound: / })
    .click();
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /^Open an audio file/ }).click();
  await (await picker).setFiles(file);
}

/** Opens a file and waits until the sheet is drawn from it. */
export async function drawFrom(page: Page, file: Upload): Promise<void> {
  await openAudio(page, file);
  await expect(choice(page, file.name)).toBeVisible();
  await settled(page);
}

export async function drop(page: Page, { buffer, name, mimeType }: Upload): Promise<void> {
  const dataTransfer = await page.evaluateHandle(
    ({ base64, name, mimeType }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const data = new DataTransfer();
      data.items.add(new File([bytes], name, { type: mimeType }));
      return data;
    },
    { base64: buffer.toString('base64'), name, mimeType },
  );
  await page.dispatchEvent('main', 'dragenter', { dataTransfer });
  await expect(page.getByText('Drop a sound, a picture or a document')).toBeVisible();
  await page.dispatchEvent('main', 'drop', { dataTransfer });
  await expect(page.getByText('Drop a sound, a picture or a document')).toBeHidden();
}
