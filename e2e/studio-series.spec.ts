import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { Doc } from '../src/doc/types.ts';
import { sine } from '../tests/support/wav.ts';
import { toneFile, wavFile } from './sound.ts';
import {
  asSomebodyElse,
  documentIn,
  expect,
  has,
  LEFT_EARLY,
  openDocument,
  saveDocument,
  settled,
  test,
} from './studio.ts';

// These tests leave the page while it may still be keeping something.
test.use({ expected: [[LEFT_EARLY], { scope: 'test' }] });

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Series' });
const cards = (page: Page) => dialog(page).getByRole('list', { name: 'Sheets' }).locator('> li');
const said = (page: Page) => dialog(page).locator('.series-said');
const words = (page: Page, field: string, sheet: number) =>
  dialog(page).getByRole('textbox', { name: `${field} of sheet ${sheet}`, exact: true });
const documentOf = async (page: Page): Promise<Doc> => documentIn(await saveDocument(page));

async function open(page: Page): Promise<void> {
  await page.locator('.header .sound').click();
  await page.getByRole('menuitem', { name: 'Series', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
}
async function close(page: Page): Promise<void> {
  await dialog(page).getByRole('button', { name: 'Close' }).first().click();
  await expect(dialog(page)).toBeHidden();
}
async function choose(page: Page, sheet: number, what: string): Promise<void> {
  await cards(page)
    .nth(sheet - 1)
    .getByRole('button', { name: /^More for/ })
    .click();
  await page.getByRole('menuitem', { name: what, exact: true }).click();
  await expect(page.getByRole('menu')).toBeHidden();
}
/** Every picture that is in sight, or has been. */
async function drawn(page: Page, count: number): Promise<void> {
  await expect(cards(page)).toHaveCount(count);
  for (const card of await cards(page).all()) {
    const picture = card.locator('canvas');
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).toHaveAttribute('data-state', 'drawn', { timeout: 20_000 });
  }
}

/** What Python finds in an archive. */
function unpacked(path: string): { bad: string | null; names: string[]; sizes: number[] } {
  const read = `
import json, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
print(json.dumps({"bad": z.testzip(), "names": z.namelist(), "sizes": [i.file_size for i in z.infolist()]}))`;
  return JSON.parse(execFileSync('python3', ['-I', '-c', read, path], { encoding: 'utf8' }));
}

async function saved(page: Page, press: () => Promise<void>, work: (path: string) => void) {
  const [file] = await Promise.all([page.waitForEvent('download'), press()]);
  const folder = mkdtempSync(join(tmpdir(), 'soundprint-series-'));
  try {
    const path = join(folder, file.suggestedFilename());
    await file.saveAs(path);
    work(path);
  } finally {
    rmSync(folder, { recursive: true });
  }
  return file.suggestedFilename();
}

const album = [
  toneFile('01_Élégie.wav'),
  wavFile('02 - 夜の海.wav', [sine(3, 44_100, 440, 0.5)], 44_100),
];

/** What may differ lies in a fold on small screens. */
async function unfold(page: Page): Promise<void> {
  const fold = dialog(page).locator('.series-rail summary');
  if (await fold.isVisible()) await fold.click();
}

test('begins with one sheet, and takes tracks that are dropped on it', async ({ studio }) => {
  await open(studio);
  await expect(dialog(studio).getByRole('switch')).toHaveCount(0);
  await dialog(studio).getByRole('button', { name: 'Draw this one four ways' }).click();
  await drawn(studio, 4);
  await unfold(studio);
  await expect(dialog(studio).getByRole('switch', { name: 'Settings', exact: true })).toBeChecked();
  const files = album.map(({ name, buffer }) => [name, buffer.toString('base64')] as const);
  await studio.evaluate((all) => {
    const dataTransfer = new DataTransfer();
    for (const [name, text] of all) {
      const bytes = Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
      dataTransfer.items.add(new File([bytes], name, { type: 'audio/wav' }));
    }
    for (const type of ['dragenter', 'drop'])
      document.body.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true }));
  }, files);
  await expect(cards(studio)).toHaveCount(6);
  // The open sheet is still drawn from its own sound.
  await close(studio);
  expect((await documentOf(studio)).sound?.id).toBe('ballast');
});

test('makes a series of an album, and saves every sheet in one file', async ({ studio }) => {
  await open(studio);
  await dialog(studio).getByLabel('Audio files of the series').setInputFiles(album);
  await drawn(studio, 3);
  await expect(words(studio, 'Title', 2)).toHaveAttribute('placeholder', 'Élégie');
  await expect(words(studio, 'Title', 3)).toHaveAttribute('placeholder', '夜の海');

  // A file that is there already, and one that is no sound.
  await dialog(studio)
    .getByLabel('Audio files of the series')
    .setInputFiles([
      album[0] as (typeof album)[number],
      { ...toneFile('notes.txt'), mimeType: 'text/plain' },
    ]);
  await expect(dialog(studio).getByRole('alert')).toContainText('is in the series already');
  await expect(dialog(studio).getByRole('alert')).toContainText('notes.txt is not a sound.');
  await expect(cards(studio)).toHaveCount(3);

  // The page goes away, and with it everything that was in memory.
  await words(studio, 'Title', 2).fill('Lament');
  await words(studio, 'Title', 2).press('Enter');
  await close(studio);
  await studio.reload();
  await settled(studio);
  await open(studio);
  await expect(words(studio, 'Title', 2)).toHaveValue('Lament');

  const name = await saved(
    studio,
    () => dialog(studio).getByRole('button', { name: 'Save all as ZIP' }).click(),
    (path) => {
      const { bad, names, sizes } = unpacked(path);
      expect(bad).toBeNull();
      expect(names).toEqual(['01-ballast.pdf', '02-lament.pdf', '03-夜の海.pdf']);
      for (const size of sizes) expect(size).toBeGreaterThan(5000);
      const first =
        'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); sys.stdout.buffer.write(z.read(z.namelist()[1]))';
      const pdf = execFileSync('python3', ['-I', '-c', first, path], { maxBuffer: 1e8 });
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    },
  );
  expect(name).toBe('ballast-series.zip');
  await expect(said(studio)).toContainText('Saved ballast-series.zip with 3 sheets');
});

test('lets chosen things differ, moves sheets and takes back a removal', async ({ studio }) => {
  await open(studio);
  await drawn(studio, 1);
  await choose(studio, 1, 'Another version');
  await expect(dialog(studio)).toContainText('look the same as long as nothing may differ');
  await unfold(studio);
  await dialog(studio).getByRole('switch', { name: 'Colours' }).click();
  await dialog(studio).getByRole('switch', { name: 'Settings', exact: true }).click();
  await expect(dialog(studio)).not.toContainText('look the same');
  await dialog(studio).getByRole('switch', { name: 'Layers' }).click();
  await drawn(studio, 2);
  const looks = () =>
    cards(studio)
      .locator('canvas')
      .evaluateAll((all) => all.map((one) => (one as HTMLCanvasElement).toDataURL()));
  const [one, two] = await looks();
  expect(one).not.toBe(two);

  await dialog(studio).getByRole('button', { name: 'Add tracks' }).click();
  await studio.getByRole('menuitem', { name: 'Glasswork' }).click();
  await drawn(studio, 3);
  const back = cards(studio).nth(2).getByRole('button', { name: 'Move sheet 3 back' });
  await back.press('Enter');
  await expect(said(studio)).toHaveText('Glasswork is now sheet 2 of 3.');
  // The keyboard stays with the sheet that moved.
  await expect(
    cards(studio).nth(1).getByRole('button', { name: 'Move sheet 2 back' }),
  ).toBeFocused();
  await drawn(studio, 3);
  expect((await looks())[2]).toBe(two);

  await choose(studio, 2, 'Remove');
  await expect(cards(studio)).toHaveCount(2);
  await said(studio).getByRole('button', { name: 'Undo' }).click();
  await expect(cards(studio)).toHaveCount(3);
  await close(studio);
  const { series, objects } = await documentOf(studio);
  expect(series?.vary).toEqual(['palette', 'params']);
  expect(series?.sheets.map(({ sound, turn }) => [sound.id, turn])).toEqual([
    ['ballast', 0],
    ['glasswork', 2],
    ['ballast', 1],
  ]);
  expect(objects.flatMap((object) => (object.kind === 'art' ? [object.held] : []))).toEqual([
    [expect.any(String)],
  ]);
});

test('makes a contact sheet, and documents of their own', async ({ studio }) => {
  await open(studio);
  await dialog(studio).getByRole('button', { name: 'Add tracks' }).click();
  await studio.getByRole('menuitem', { name: 'Tidewater' }).click();
  await drawn(studio, 2);
  const more = async (what: string) => {
    await dialog(studio).getByRole('button', { name: 'More ways to save' }).click();
    await studio.getByRole('menuitem', { name: what }).click();
  };
  await saved(
    studio,
    () => more('Contact sheet, PDF'),
    (path) => {
      if (!has('pdfinfo')) return;
      const about = execFileSync('pdfinfo', [path], { encoding: 'utf8' });
      expect(about).toMatch(/Pages:\s+1\n/);
      expect(about).toMatch(/Page size:\s+1190\.\d+ x 841\.\d+ pts/);
    },
  );
  await more('Keep each as a document');
  await expect(said(studio)).toContainText('2 sheets are now among your documents.');

  await choose(studio, 2, 'Open as its own document');
  await expect(dialog(studio)).toBeHidden();
  await settled(studio);
  const { name, sound, series } = await documentOf(studio);
  expect({ name, sound: sound?.id, series }).toEqual({
    name: 'Tidewater',
    sound: 'tidewater',
    series: undefined,
  });
});

test('refuses to save a series while a sound is missing, and says which', async ({ studio }) => {
  await open(studio);
  await dialog(studio)
    .getByLabel('Audio files of the series')
    .setInputFiles(album[0] as (typeof album)[number]);
  await expect(cards(studio)).toHaveCount(2);
  await close(studio);
  const file = documentIn(await saveDocument(studio));
  await asSomebodyElse(studio);
  await openDocument(studio, 'album.json', Buffer.from(JSON.stringify(file)));
  await settled(studio);
  await open(studio);
  await expect(cards(studio).nth(1)).toContainText('The sound 01_Élégie.wav is not here.');
  await dialog(studio).getByRole('button', { name: 'Save all as ZIP' }).click();
  await expect(said(studio)).toContainText('Sheet 2, “Élégie”: An artwork has no sound');

  // The same file again brings it back, and adds nothing.
  await dialog(studio)
    .getByLabel('Audio files of the series')
    .setInputFiles(album[0] as (typeof album)[number]);
  await expect(cards(studio).nth(1)).not.toContainText('is not here');
  await drawn(studio, 2);
});
