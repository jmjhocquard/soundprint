import type { Page } from '@playwright/test';
import type { Doc } from '../src/doc/types.ts';
import { sine } from '../tests/support/wav.ts';
import { toneFile, type Upload, wavFile } from './app.ts';
import {
  asSomebodyElse,
  documentIn,
  drag,
  expect,
  LEFT_EARLY,
  openDocument,
  type Rect,
  saveDocument,
  settled,
  stage,
  test,
} from './studio.ts';

test.use({ panel: 'Sound' });

const bar = (page: Page) => page.getByRole('region', { name: 'Playback and passage' });
const choice = (page: Page, name: string) =>
  bar(page).getByRole('button', { name: `Sound: ${name}` });
const documentOf = async (page: Page): Promise<Doc> => documentIn(await saveDocument(page));
const clock = async (page: Page) => {
  const said = (await bar(page).locator('.clock span').first().textContent()) ?? '';
  const [minutes = 0, seconds = 0] = said.split(':').map(Number);
  return minutes * 60 + seconds;
};

/** Through the menu, as a person does it. */
async function openAudio(page: Page, file: Upload): Promise<void> {
  await bar(page)
    .getByRole('button', { name: /^Sound: / })
    .click();
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /^Open an audio file/ }).click();
  await (await picker).setFiles(file);
}

async function drop(page: Page, { buffer, name, mimeType }: Upload): Promise<void> {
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

test('draws the sheet from a file, and goes back in one step', async ({ studio }) => {
  const before = await documentOf(studio);
  await openAudio(studio, toneFile('night_bus.wav'));
  await expect(choice(studio, 'night_bus.wav')).toBeVisible();
  await expect(bar(studio)).toContainText('0:02 Mono');
  await settled(studio);
  await expect(studio.getByRole('img', { name: /night bus/i })).toBeVisible();
  const after = await documentOf(studio);
  expect(after.sound).toMatchObject({ name: 'night_bus.wav' });
  expect(after.sound?.id).toMatch(/^s-[0-9a-f]{32}$/);
  expect(after.details.title).toBe('night bus');

  await studio.getByRole('button', { name: 'Undo change sound' }).click();
  await expect(choice(studio, 'Ballast')).toBeVisible();
  await settled(studio);
  expect(await documentOf(studio)).toEqual(before);
  await studio.getByRole('button', { name: 'Redo change sound' }).click();
  await settled(studio);
  expect(await documentOf(studio)).toEqual(after);
});

test('knows a file by what is in it, not by its name', async ({ studio }) => {
  const ids: (string | undefined)[] = [];
  const other = wavFile('one.wav', [sine(3, 44_100, 440, 0.5)], 44_100);
  for (const [file, length] of [
    [toneFile('one.wav'), '0:02'],
    [other, '0:03'],
    [toneFile('three.wav'), '0:02'],
  ] as const) {
    await drop(studio, file);
    await expect(bar(studio)).toContainText(`${length} Mono`);
    await expect(choice(studio, file.name)).toBeVisible();
    await settled(studio);
    ids.push((await documentOf(studio)).sound?.id);
  }
  expect(ids[0]).toBe(ids[2]);
  expect(ids[0]).not.toBe(ids[1]);
});

test('changes to another built-in piece', async ({ studio }) => {
  await choice(studio, 'Ballast').click();
  await studio.getByRole('menuitem', { name: /^Glasswork/ }).click();
  await expect(choice(studio, 'Glasswork')).toBeVisible();
  await settled(studio);
  await expect(studio.getByRole('img', { name: /Glasswork/ })).toBeVisible();
});

test.describe('a file that is no sound', () => {
  // Firefox also logs a file it cannot decode.
  test.use({ expected: [[/could not be decoded|Cannot decode/i], { scope: 'test' }] });

  test('is refused, and the sheet stays as it was', async ({ studio }) => {
    const before = await documentOf(studio);
    const noise = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 251));
    await openAudio(studio, { name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: noise });
    await expect(studio.getByRole('alert')).toContainText("broken.mp3: This browser can't read");
    const refusal = studio.locator('.message-alert');
    await refusal.getByRole('button', { name: 'Close' }).click();
    await expect(studio.getByRole('alert')).toBeHidden();
    await drop(studio, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('la') });
    await expect(studio.getByRole('alert')).toContainText('not a sound, a picture or a Soundprint');
    expect(await documentOf(studio)).toEqual(before);
  });
});

test('says that a silent file is silent', async ({ studio }) => {
  await openAudio(studio, wavFile('silence.wav', [new Float32Array(44_100)], 44_100));
  await expect(studio.getByRole('alert')).toContainText('This file is silent');
  await settled(studio);
});

test('draws from a passage, and one undo takes back the whole drag', async ({
  studio,
  isMobile,
}) => {
  const start = (await documentOf(studio)).range;
  const thumb = bar(studio).getByRole('slider', { name: 'Passage start' });
  const { x, y, width, height } = (await bar(studio)
    .locator('.passage-thumb')
    .first()
    .boundingBox()) as Rect;
  const from = [x + width / 2, y + height / 2] as const;
  await drag(studio, from, [from[0] + 60, from[1]], { touch: isMobile });
  await expect(thumb).not.toHaveValue(String(start.from));
  await settled(studio);
  const dragged = (await documentOf(studio)).range;
  expect(dragged.from).toBeGreaterThan(0.03);
  expect(dragged.to).toBe(1);

  await thumb.focus();
  await studio.keyboard.press('ArrowRight');
  await settled(studio);
  expect((await documentOf(studio)).range.from).toBeCloseTo(dragged.from + 0.001, 6);

  const undo = studio.getByRole('button', { name: 'Undo change passage' });
  await undo.click();
  expect((await documentOf(studio)).range).toEqual(dragged);
  await undo.click();
  expect((await documentOf(studio)).range).toEqual(start);
  await settled(studio);
});

test('plays and stops with the button and the space bar', async ({ studio }) => {
  const [play, pause] = ['Play', 'Pause'].map((name) =>
    bar(studio).getByRole('button', { name, exact: true }),
  ) as [ReturnType<Page['getByRole']>, ReturnType<Page['getByRole']>];
  await play.click();
  await expect.poll(() => clock(studio)).toBeGreaterThan(0.5);
  await pause.click();
  await expect(play).toBeVisible();
  const held = await clock(studio);
  await studio.waitForTimeout(400);
  expect(await clock(studio)).toBe(held);

  await stage(studio).focus();
  await studio.keyboard.press('Space');
  await expect(pause).toBeVisible();
  await studio.keyboard.press('Space');
  await expect(play).toBeVisible();
});

test('moves the view with the space bar held, without playing', async ({ studio, isMobile }) => {
  test.skip(isMobile, 'A phone has no space bar to hold.');
  const before = await documentOf(studio);
  await stage(studio).focus();
  await studio.keyboard.press('1');
  const sheet = studio.locator('.desk-sheet');
  const { x, y } = (await sheet.boundingBox()) as Rect;
  const { x: left, y: top, width, height } = (await stage(studio).boundingBox()) as Rect;
  const at = [left + width / 2, top + height / 2] as const;
  await studio.keyboard.down('Space');
  await drag(studio, at, [at[0] - 40, at[1] - 50]);
  await studio.keyboard.up('Space');
  const moved = (await sheet.boundingBox()) as Rect;
  expect([moved.x - x, moved.y - y].map(Math.round)).toEqual([-40, -50]);
  await studio.waitForTimeout(300);
  await expect(bar(studio).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  expect(await documentOf(studio)).toEqual(before);
});

test.describe('in the browser of somebody else', () => {
  test.use({ expected: [[LEFT_EARLY], { scope: 'test' }] });

  test('asks for the sound of a document that came without it', async ({ studio }) => {
    const file = toneFile('night_bus.wav');
    await openAudio(studio, file);
    await expect(choice(studio, file.name)).toBeVisible();
    await settled(studio);
    const saved = await saveDocument(studio);
    // As a file from before measurements were packed with it.
    const document = documentIn(saved);
    await asSomebodyElse(studio, 'Sound');
    await openDocument(studio, saved.name, Buffer.from(JSON.stringify(document)));
    await expect(bar(studio)).toContainText('drawn from night_bus.wav, which is not part of it');

    const picker = studio.waitForEvent('filechooser');
    await bar(studio).getByRole('button', { name: 'Open the file' }).click();
    await (await picker).setFiles({ ...file, name: 'the same, renamed.wav' });
    await expect(bar(studio).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await settled(studio);
    // Nothing about the document is different, so there is nothing to undo.
    expect(await documentOf(studio)).toEqual(document);
    await expect(studio.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  });
});
