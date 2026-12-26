import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { Doc } from '../src/doc/types.ts';
import { sine } from '../tests/support/wav.ts';
import { wavFile } from './sound.ts';
import {
  documentIn,
  expect,
  exportAs,
  has,
  kept,
  openPanel,
  openPart,
  type Saved,
  saveDocument,
  settled,
  test,
} from './studio.ts';

const documentOf = async (page: Page): Promise<Doc> => documentIn(await saveDocument(page));
const play = (page: Page) => page.getByRole('button', { name: 'Play', exact: true });
const pause = (page: Page) => page.getByRole('button', { name: 'Pause', exact: true });
const exporting = (page: Page) => page.getByRole('dialog', { name: 'Export' });
/** A panel that is still fading out would be taken for an open one. */
async function closeExport(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(exporting(page)).toBeHidden();
}
const film = (page: Page) => page.getByRole('dialog', { name: 'Save in motion' });

/** A small print of what the canvas shows, to tell one moment from another. */
const look = (page: Page) =>
  page.locator('.desk-canvas').evaluate((canvas) => {
    const small = document.createElement('canvas');
    [small.width, small.height] = [48, 48];
    const context = small.getContext('2d', { willReadFrequently: true });
    context?.drawImage(canvas as HTMLCanvasElement, 0, 0, 48, 48);
    return Array.from(context?.getImageData(0, 0, 48, 48).data ?? []).join();
  });

/** Two seconds of a tone and a louder one, so that a film of all of it is short. */
async function shortSound(page: Page): Promise<void> {
  const tones = sine(2, 44_100, 330, 0.6).map((value, i) => value * (i < 44_100 ? 0.2 : 1));
  await openPanel(page, 'Sound');
  await page.getByRole('button', { name: /^Sound: / }).click();
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /^Open an audio file/ }).click();
  await (await picker).setFiles(wavFile('two seconds.wav', [Float32Array.from(tones)], 44_100));
  await expect(page.getByRole('button', { name: 'Sound: two seconds.wav' })).toBeVisible();
  await settled(page);
}

async function openFilm(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await exporting(page).getByRole('button', { name: 'Save in motion' }).click();
  await expect(film(page)).toBeVisible();
}

async function pick(page: Page, label: string, option: string | RegExp): Promise<void> {
  await film(page).getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
  await expect(page.getByRole('listbox')).toBeHidden();
}

/** Something to work on in a folder of its own. */
function inFolder<T>(files: readonly Saved[], work: (paths: string[], folder: string) => T): T {
  const folder = mkdtempSync(join(tmpdir(), 'soundprint-motion-'));
  try {
    const paths = files.map(({ name, bytes }, i) => {
      const path = join(folder, `${i}-${name}`);
      writeFileSync(path, bytes);
      return path;
    });
    return work(paths, folder);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

test('moves with its sound, and stands still at a moment that is kept', async ({ studio }) => {
  // On a phone the sheet makes room for the panel, so it is looked at beside each of them.
  await openPanel(studio, 'Sound');
  await settled(studio);
  const whole = await look(studio);
  await play(studio).click();
  await expect(pause(studio)).toBeVisible();
  const seen = new Set<string>();
  await expect.poll(async () => seen.add(await look(studio)).size, { timeout: 15_000 }).toBe(4);
  await pause(studio).click();
  // At rest it is the whole drawing again.
  await expect.poll(() => look(studio)).toBe(whole);

  await openPanel(studio, 'Settings');
  await openPart(studio, 'Motion');
  await settled(studio);
  const finished = await look(studio);
  await studio.getByRole('button', { name: 'Keep this moment' }).click();
  await settled(studio);
  const still = await look(studio);
  expect(still).not.toBe(finished);
  const doc = await documentOf(studio);
  expect(doc.motion?.still).toBeGreaterThan(0);
  const one = await exportAs(studio, 'PDF');
  await closeExport(studio);
  await studio.getByRole('button', { name: 'Show the whole drawing' }).click();
  await settled(studio);
  expect(await look(studio)).toBe(finished);
  const all = await exportAs(studio, 'PDF');
  expect(one.bytes.equals(all.bytes)).toBe(false);
});

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' }, panel: 'Sound' });
  test('plays without moving the artwork', async ({ studio }) => {
    const whole = await look(studio);
    await play(studio).click();
    await expect(pause(studio)).toBeVisible();
    for (let i = 0; i < 4; i++) {
      await studio.waitForTimeout(200);
      expect(await look(studio)).toBe(whole);
    }
  });
});

test('saves a film with the sound in it', async ({ studio }) => {
  test.slow();
  test.skip(!has('ffprobe') || !has('ffmpeg'), 'Needs ffmpeg to look into films.');
  await shortSound(studio);
  await openFilm(studio);
  await pick(studio, 'Size', /^720 × /);
  await pick(studio, 'Frames a second', '24');
  for (const kind of ['MP4', 'WebM']) {
    await film(studio).getByRole('radio', { name: kind }).click();
    const save = film(studio).getByRole('button', { name: `Save ${kind}` });
    const cannot = film(studio).getByText('This browser cannot make such a film.');
    await expect(
      cannot.or(film(studio).locator('.button-solid:not([aria-disabled])')),
    ).toBeVisible();
    if (await cannot.isVisible()) continue;
    const heard = await film(studio).getByRole('switch', { name: 'With sound' }).isVisible();
    const saved = await kept(studio, () => save.click());
    expect(saved.name).toBe(`two-seconds.${kind.toLowerCase()}`);
    await expect(film(studio).getByRole('status')).toContainText('Saved two-seconds');
    const facts = inFolder([saved], ([path = '']) =>
      JSON.parse(
        execFileSync(
          'ffprobe',
          ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', path],
          { encoding: 'utf8' },
        ),
      ),
    );
    const [video, audio] = ['video', 'audio'].map((type) =>
      facts.streams.find(({ codec_type }: { codec_type: string }) => codec_type === type),
    );
    expect([video.width, video.height, Number(video.nb_read_frames)]).toEqual([720, 900, 48]);
    expect(video.avg_frame_rate).toBe('24/1');
    expect(Number(facts.format.duration)).toBeCloseTo(2, 0);
    expect(Boolean(audio)).toBe(heard);

    // The last frame is the whole drawing, in the colours of the sheet.
    await film(studio).getByRole('button', { name: 'Close' }).click();
    const print = await exportAs(studio, 'PNG');
    await closeExport(studio);
    const apart = inFolder([saved, print], ([moving = '', flat = '']) => {
      const small = (path: string, ...before: string[]) =>
        execFileSync(
          'ffmpeg',
          [
            // Films keep colour at half the size. Shrinking that would mix neighbours a print keeps apart.
            ...['-v', 'error', ...before, '-i', path],
            ...['-vf', 'format=gbrp,scale=36:45:flags=area'],
            ...['-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'],
          ],
          { maxBuffer: 1 << 24 },
        );
      const [a, b] = [small(moving, '-ss', String(47 / 24 - 0.01)), small(flat)];
      expect(a.length).toBe(b.length);
      return a.reduce((sum, value, i) => sum + Math.abs(value - (b[i] as number)), 0) / a.length;
    });
    expect(apart).toBeLessThan(6);
    await openFilm(studio);
    await pick(studio, 'Size', /^720 × /);
    await pick(studio, 'Frames a second', '24');
  }
});

test('saves the frames as pictures, and can be stopped', async ({ studio }) => {
  test.slow();
  await shortSound(studio);
  await openFilm(studio);
  await film(studio).getByRole('radio', { name: 'Frames' }).click();
  await pick(studio, 'Length', '60 seconds');
  await pick(studio, 'Frames a second', '60');
  await expect(film(studio).getByRole('status')).toContainText('more than 1800 pictures');
  await expect(film(studio).getByRole('button', { name: 'Save frames' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await pick(studio, 'Length', '30 seconds');
  await film(studio).getByRole('button', { name: 'Save frames' }).click();
  await expect(film(studio).getByRole('status')).toContainText('% of 1800 frames');
  await film(studio).getByRole('button', { name: 'Stop' }).click();
  await expect(film(studio).getByRole('status')).toContainText('Stopped. Nothing was saved.');

  await pick(studio, 'Length', /^As long as the sound/);
  await pick(studio, 'Size', /^720 × /);
  await pick(studio, 'Frames a second', '24');
  const saved = await kept(studio, () =>
    film(studio).getByRole('button', { name: 'Save frames' }).click(),
  );
  expect(saved.name).toBe('two-seconds-frames.zip');
  const read = `
import json, sys, zipfile, struct
z = zipfile.ZipFile(sys.argv[1])
names = z.namelist()
size = lambda n: struct.unpack('>II', z.read(n)[16:24])
print(json.dumps({"bad": z.testzip(), "names": names, "size": size(names[0]), "all": len(set(z.read(n) for n in names))}))`;
  const found = inFolder([saved], ([path = '']) =>
    JSON.parse(execFileSync('python3', ['-I', '-c', read, path], { encoding: 'utf8' })),
  );
  expect(found.bad).toBeNull();
  expect(found.names).toHaveLength(48);
  expect([found.names[0], found.names[47]]).toEqual(['01-frame.png', '48-frame.png']);
  expect(found.size).toEqual([720, 900]);
  expect(found.all).toBeGreaterThan(20);
});
