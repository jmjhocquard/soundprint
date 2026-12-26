import { closeSync, openSync, readFileSync, truncateSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { encodeWav, sine } from '../tests/support/wav.ts';
import {
  bar,
  choice,
  documentOf,
  drawFrom,
  openAudio,
  player,
  toneFile,
  type Upload,
  wavFile,
} from './sound.ts';
import { expect, HOME, openPanel, openPart, settled, test } from './studio.ts';

test.use({ panel: 'Sound' });

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

/** What was measured, as the fields of a text print it. */
async function measured(page: Page): Promise<string> {
  const doc = await documentOf(page);
  const id = doc.sound?.id ?? '';
  return page.evaluate(
    async ({ id }) => {
      const open = indexedDB.open('soundprint');
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const read = (): Promise<{ map: Record<string, number> } | undefined> =>
        new Promise((resolve, reject) => {
          const got = db.transaction('sounds').objectStore('sounds').get(id);
          got.onsuccess = () => resolve(got.result);
          got.onerror = () => reject(got.error);
        });
      let kept = await read();
      // It is kept a moment after the sheet is drawn.
      for (let i = 0; !kept && i < 50; i++) {
        await new Promise((next) => setTimeout(next, 200));
        kept = await read();
      }
      db.close();
      const { duration = 0, channels = 0, peak = 0, rms = 0 } = kept?.map ?? {};
      const level = (value: number) => (20 * Math.log10(value)).toFixed(1);
      return `${duration.toFixed(2)} s, ${channels}, ${level(peak)}, ${level(rms)}`;
    },
    { id },
  );
}

test('measures a WAV as it is, without mixing or resampling it', async ({ studio }) => {
  const left = sine(1, 44_100, 440, 0.5);
  // Mixed to mono, these two would leave nothing.
  await drawFrom(studio, wavFile('phase.wav', [left, left.map((value) => -value)], 44_100));
  expect(await measured(studio)).toBe('1.00 s, 2, -6.0, -9.0');
  // One full scale sample survives only if the decoder does not resample.
  const impulse = new Float32Array(11_025);
  impulse[5000] = 1;
  await drawFrom(studio, wavFile('impulse.wav', [impulse], 11_025));
  expect(await measured(studio)).toMatch(/^1\.00 s, 1, -?0\.0, /);
});

test('decodes an MP3, and a live recording that does not state its length', async ({ studio }) => {
  await openAudio(studio, fixture('tone.mp3'));
  await expect(choice(studio, 'tone.mp3')).toBeVisible();
  await expect(bar(studio)).toContainText('0:02 Stereo');
  await openAudio(studio, fixture('live.webm'));
  await expect(choice(studio, 'live.webm')).toBeVisible();
  await expect(bar(studio)).toContainText('0:02 Mono');
  await settled(studio);
});

test('plays and draws an AIFF, which most browsers do not know', async ({ studio }) => {
  await openAudio(studio, fixture('tone.aiff'));
  await expect(choice(studio, 'tone.aiff')).toBeVisible();
  await expect(bar(studio)).toContainText('0:01 Mono');
  await settled(studio);
  await expect(studio.getByRole('alert')).toBeEmpty();
  await player(studio).getByRole('button', { name: 'Play', exact: true }).click();
  await expect(player(studio).getByRole('button', { name: 'Pause' })).toBeVisible();
});

test.describe('files that were cut off', () => {
  test.use({ expected: [[/could not be decoded|Cannot decode/i], { scope: 'test' }] });

  test('are drawn as far as they go, and never without a word', async ({ studio, browserName }) => {
    test.slow();
    for (const name of ['tone.flac', 'xing.mp3', 'tone.opus', 'tone.ogg', 'tone.m4a']) {
      const whole = readFileSync(fixture(name));
      const alert = studio.getByRole('alert');
      await openAudio(studio, { name, mimeType: '', buffer: whole });
      await expect(choice(studio, name).or(alert.getByText(/can't read that/))).toBeVisible();
      if (await alert.getByText(/can't read that/).isVisible()) {
        // Without its codec, WebKit on Linux says so. The other browsers know all of these.
        expect(browserName, name).toBe('webkit');
        await studio.locator('.message-alert').getByRole('button', { name: 'Close' }).click();
        continue;
      }
      await settled(studio);
      await expect(alert, name).toBeEmpty();
      const cut = `cut ${name}`;
      await openAudio(studio, {
        ...{ name: cut, mimeType: '', buffer: whole.subarray(0, Math.floor(whole.length * 0.6)) },
      });
      // Browsers differ in what they still read. All of them say that it is not all.
      await expect(alert, name).toContainText(/is not complete|is missing|ends too early/);
      // Firefox refuses a torn FLAC, unless its last frame is taken off first.
      if (name === 'tone.flac') await expect(choice(studio, cut)).toBeVisible();
      await settled(studio);
      await studio
        .locator('.message-alert')
        .filter({ hasText: /not complete|missing|too early/ })
        .getByRole('button', { name: 'Close' })
        .click();
    }
  });
});

test('checks length and channels before it decodes', async ({ studio }) => {
  // Any decode here would be the fault, so they are counted.
  await studio.evaluate(() => {
    const decode = OfflineAudioContext.prototype.decodeAudioData;
    document.documentElement.dataset.decodes = '0';
    OfflineAudioContext.prototype.decodeAudioData = function (...args) {
      const { dataset } = document.documentElement;
      dataset.decodes = String(Number(dataset.decodes) + 1);
      return decode.apply(this, args);
    };
  });
  // Five minutes of 32 channels in 8 bits at 3000 Hz: a 29 MB file that decodes to 307 MB.
  const bytes = Buffer.alloc(44 + 300 * 3000 * 32, 128);
  Buffer.from(encodeWav([new Float32Array(0)], 3000)).copy(bytes);
  bytes.writeUInt16LE(32, 22);
  bytes.writeUInt16LE(32, 32);
  bytes.writeUInt16LE(8, 34);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  await openAudio(studio, { name: 'wide.wav', mimeType: 'audio/wav', buffer: bytes });
  await expect(studio.getByRole('alert')).toContainText('too many channels');
  await expect(studio.locator('html')).toHaveAttribute('data-decodes', '0');
});

test('starts one decode at a time and draws only the last file', async ({ studio }) => {
  await studio.evaluate(() => {
    const decode = OfflineAudioContext.prototype.decodeAudioData;
    const { dataset } = document.documentElement;
    dataset.running = '0';
    dataset.most = '0';
    OfflineAudioContext.prototype.decodeAudioData = async function (...args) {
      dataset.running = String(Number(dataset.running) + 1);
      dataset.most = String(Math.max(Number(dataset.most), Number(dataset.running)));
      await new Promise((resolve) => setTimeout(resolve, 300));
      const buffer = await decode.apply(this, args);
      dataset.running = String(Number(dataset.running) - 1);
      return buffer;
    };
  });
  // Each its own recording, because the same one is not opened twice.
  for (const [i, name] of ['one.wav', 'two.wav', 'three.wav'].entries()) {
    await openAudio(studio, wavFile(name, [sine(2, 44_100, 220 * (i + 1), 0.5)], 44_100));
  }
  await expect(choice(studio, 'three.wav')).toBeVisible();
  await expect(studio.locator('html')).toHaveAttribute('data-most', '1');
  expect((await documentOf(studio)).details.title).toBe('three');
});

test('says that a recording is open already, and leaves the sheet as it is', async ({ studio }) => {
  await openAudio(studio, toneFile('first.wav'));
  await expect(choice(studio, 'first.wav')).toBeVisible();
  const before = await documentOf(studio);
  await openAudio(studio, toneFile('renamed.wav'));
  await expect(studio.getByText('first.wav is open already.')).toBeAttached();
  expect(await documentOf(studio)).toEqual(before);
});

test.describe('files it cannot use', () => {
  // Firefox also logs a file it cannot decode.
  test.use({ expected: [[/could not be decoded|Cannot decode/i], { scope: 'test' }] });
  const wrong: (Upload & { says: string })[] = [
    { name: 'empty.wav', buffer: Buffer.alloc(0), says: 'no audio' },
    {
      name: 'cut.wav',
      buffer: Buffer.from(encodeWav([sine(1, 8000, 100)], 8000)).subarray(0, 30),
      says: "can't read",
    },
    {
      name: 'long.wav',
      buffer: Buffer.from(encodeWav([new Float32Array(8000 * 601)], 8000)),
      says: 'limit is 10 minutes',
    },
  ].map((one) => ({ ...one, mimeType: 'audio/wav' }));

  test('are explained, and leave the sheet as it was', async ({ studio }, info) => {
    const before = await documentOf(studio);
    for (const { says, ...file } of wrong) {
      await openAudio(studio, file);
      await expect(studio.getByRole('alert')).toContainText(says);
      expect(await documentOf(studio)).toEqual(before);
      await studio
        .locator('.message-alert')
        .filter({ hasText: file.name })
        .getByRole('button', { name: 'Close' })
        .click();
      await expect(studio.getByRole('alert')).toBeHidden();
    }
    // Refused by its size, before any of it is read.
    const path = info.outputPath('huge.wav');
    closeSync(openSync(path, 'w'));
    truncateSync(path, 130 * 1024 * 1024);
    await openAudio(studio, path);
    await expect(studio.getByRole('alert')).toContainText('130 MB. The limit is 120 MB');
    await drawFrom(studio, toneFile());
  });
});

test('stops everything when a file is cancelled', async ({ page }) => {
  await page.addInitScript(() => {
    const Original = window.Worker;
    const counts = { made: 0, stopped: 0 };
    Object.assign(window, { analysis: counts, hold: false });
    window.Worker = class extends Original {
      readonly #counted: boolean;
      #stopped = false;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.#counted = String(url).includes('analysis');
        if (this.#counted) counts.made++;
      }
      override terminate() {
        if (this.#counted && !this.#stopped) counts.stopped++;
        this.#stopped = true;
        super.terminate();
      }
      override postMessage(message: unknown, transfer?: unknown) {
        // The worker for the file never gets its audio.
        if (this.#counted && (window as unknown as { hold: boolean }).hold) return;
        super.postMessage(message, transfer as Transferable[]);
      }
    };
  });
  await page.goto(HOME);
  await settled(page);
  await openPanel(page, 'Sound');
  const counts = () => page.evaluate(() => (window as unknown as { analysis: object }).analysis);
  await expect.poll(counts).toEqual({ made: 1, stopped: 1 });
  await page.evaluate(() => Object.assign(window, { hold: true }));
  await openAudio(page, toneFile('slow.wav'));
  await expect.poll(counts).toEqual({ made: 2, stopped: 1 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(counts).toEqual({ made: 2, stopped: 2 });
  await expect(page.getByText('slow.wav')).toBeHidden();
  await expect(choice(page, 'Ballast')).toBeVisible();
});

test('does not blame the file when measuring fails', async ({ page }) => {
  await page.goto(HOME);
  await settled(page);
  await openPanel(page, 'Sound');
  await page.evaluate(() => {
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(`${url}`.replace(/\.js$/, '-gone.js'), options);
      }
    };
  });
  await openAudio(page, toneFile());
  await expect(page.getByRole('alert')).toContainText('measuring it failed');
  await expect(choice(page, 'Ballast')).toBeVisible();
});

test('keeps words the person typed when the sound changes', async ({ studio }) => {
  await openPanel(studio, 'Settings');
  await openPart(studio, 'Words');
  await studio.getByRole('textbox', { name: 'Title', exact: true }).fill('Mine');
  await studio.keyboard.press('Tab');
  await openPanel(studio, 'Sound');
  await drawFrom(studio, toneFile('other.wav'));
  const { details, sound } = await documentOf(studio);
  expect(details.title).toBe('Mine');
  expect(sound?.name).toBe('other.wav');
});

test('sends nothing over the network when a file is read and exported', async ({ studio }) => {
  // The sheet can appear before the page has fetched its last font.
  await studio.waitForLoadState('networkidle');
  const requests: string[] = [];
  studio.on('request', (request) => {
    const url = request.url();
    // The page asks its own site for its own code and fonts, by address only.
    const own =
      request.method() === 'GET' &&
      new URL(url).origin === new URL(studio.url()).origin &&
      /\/(assets\/[\w.-]+\.(js|wasm)|fonts\/[\w./-]+)$/.test(url);
    if (!url.startsWith('blob:') && !own) requests.push(`${request.method()} ${url}`);
  });
  await drawFrom(studio, toneFile());
  await player(studio).getByRole('button', { name: 'Play', exact: true }).click();
  await studio.getByRole('button', { name: 'Export' }).click();
  const panel = studio.getByRole('dialog', { name: 'Export' });
  await panel.getByRole('radio', { name: 'SVG', exact: true }).click();
  await panel.getByRole('button', { name: 'Save SVG' }).click();
  await expect(panel.getByText(/^Saved .*\.svg/)).toBeVisible();
  expect(requests).toEqual([]);
});
