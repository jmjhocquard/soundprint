import { closeSync, openSync, truncateSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { encodeWav, sine } from '../tests/support/wav.ts';
import { choose, expect, picture, settled, sheet, tab, test, toneFile, wavFile } from './app.ts';

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

test('opens on a finished sheet of a built-in piece', async ({ app }) => {
  await expect(sheet(app)).toHaveAccessibleName(
    /^Ballast\. Strata, Cutouts\. Drawn from Ballast, 0:46, stereo, peak −1\.0 dBFS/,
  );
});

test('measures a mono WAV and takes the title from its name', async ({ app }) => {
  await choose(app, toneFile('night_bus.wav'));
  await expect(sheet(app)).toHaveAccessibleName(
    /^night bus\. .*from night_bus\.wav, 0:02, mono, peak −6\.0 dBFS, RMS −9\.0 dBFS/,
  );
  await tab(app, 'Words');
  await expect(app.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('night bus');
  await expect(app.getByRole('textbox', { name: 'Artist' })).toHaveValue('');
});

test('keeps both channels when they are in opposite phase', async ({ app }) => {
  const left = sine(1, 44_100, 440, 0.5);
  await choose(app, wavFile('phase.wav', [left, left.map((value) => -value)], 44_100));
  await expect(sheet(app)).toHaveAccessibleName(/stereo, peak −6\.0 dBFS, RMS −9\.0 dBFS/);
});

test('reads a WAV at its own sample rate', async ({ app }) => {
  // One full scale sample survives only if the decoder does not resample.
  const impulse = new Float32Array(11_025);
  impulse[5000] = 1;
  await choose(app, wavFile('impulse.wav', [impulse], 11_025));
  await expect(sheet(app)).toHaveAccessibleName(/0:01, mono, peak 0\.0 dBFS/);
});

test('decodes an MP3', async ({ app }) => {
  await choose(app, fixture('tone.mp3'));
  await expect(sheet(app)).toHaveAccessibleName(/from tone\.mp3, 0:02, stereo, peak −\d/);
});

test('reads a live recording that does not state its length', async ({ app }) => {
  await choose(app, fixture('live.webm'));
  await expect(sheet(app)).toHaveAccessibleName(/from live\.webm, 0:02, mono/);
});

test('checks length and channels before it decodes', async ({ app }) => {
  // Any decode here would be the bug, so count them.
  await app.evaluate(() => {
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
  await choose(app, { name: 'wide.wav', mimeType: 'audio/wav', buffer: bytes });
  await expect(app.getByRole('alert')).toContainText('too many channels');
  await expect(app.locator('html')).toHaveAttribute('data-decodes', '0');
});

test('starts one decode at a time and shows only the last file', async ({ app }) => {
  await app.evaluate(() => {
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
  for (const name of ['one.wav', 'two.wav', 'three.wav']) await choose(app, toneFile(name));
  await expect(sheet(app)).toHaveAccessibleName(/^three\./);
  await expect(app.locator('html')).toHaveAttribute('data-most', '1');
});

test('says that a silent file is silent', async ({ app }) => {
  await choose(app, wavFile('silence.wav', [new Float32Array(44_100)], 44_100));
  await expect(sheet(app)).toHaveAccessibleName(/peak −inf dBFS, RMS −inf dBFS/);
  await expect(app.getByText('This file is silent')).toBeVisible();
});

test('accepts a dropped file and shows where it lands', async ({ app }) => {
  const { buffer, name, mimeType } = toneFile('dropped.wav');
  const transfer = await app.evaluateHandle(
    ({ base64, name, mimeType }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const data = new DataTransfer();
      data.items.add(new File([bytes], name, { type: mimeType }));
      return data;
    },
    { base64: buffer.toString('base64'), name, mimeType },
  );
  await app.dispatchEvent('main', 'dragenter', { dataTransfer: transfer });
  await expect(app.getByText('Drop the sound to draw it')).toBeVisible();
  await app.dispatchEvent('main', 'drop', { dataTransfer: transfer });
  await expect(app.getByText('Drop the sound to draw it')).toBeHidden();
  await expect(sheet(app)).toHaveAccessibleName(/^dropped\./);
});

test.describe('files it cannot use', () => {
  // Firefox also logs a file it cannot decode.
  test.use({ expected: [/could not be decoded|Cannot decode/i] });
  const garbage = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 251));
  const cases = [
    { title: 'noise with an audio name', name: 'broken.mp3', buffer: garbage, says: "can't read" },
    { title: 'an empty file', name: 'empty.wav', buffer: Buffer.alloc(0), says: 'no audio' },
    {
      title: 'a WAV cut off in its header',
      name: 'cut.wav',
      buffer: Buffer.from(encodeWav([sine(1, 8000, 100)], 8000)).subarray(0, 30),
      says: "can't read",
    },
    {
      title: 'a track over ten minutes',
      name: 'long.wav',
      buffer: Buffer.from(encodeWav([new Float32Array(8000 * 601)], 8000)),
      says: 'limit is 10 minutes',
    },
  ];

  for (const { title, name, buffer, says } of cases) {
    test(`explains ${title} and keeps the sheet`, async ({ app }) => {
      const before = await picture(app);
      await choose(app, { name, mimeType: 'audio/wav', buffer });
      await expect(app.getByRole('alert')).toContainText(says);
      expect(await picture(app)).toBe(before);
      await app.getByRole('button', { name: 'Dismiss' }).click();
      await expect(app.getByRole('alert')).toHaveCount(0);
      await expect(app.getByRole('button', { name: 'Open audio' })).toBeFocused();
      await choose(app, toneFile());
      await expect(sheet(app)).toHaveAccessibleName(/^tone\./);
    });
  }

  test('refuses a file over the size limit before reading it', async ({ app }, info) => {
    const path = info.outputPath('huge.wav');
    closeSync(openSync(path, 'w'));
    truncateSync(path, 130 * 1024 * 1024);
    await choose(app, path);
    await expect(app.getByRole('alert')).toContainText('130 MB. The limit is 120 MB');
  });
});

test('cancels a file in progress and keeps the sheet', async ({ app }) => {
  // Hold the decoder so the reading state stays up long enough to act on.
  await app.evaluate(() => {
    OfflineAudioContext.prototype.decodeAudioData = () => new Promise(() => {});
  });
  const before = await picture(app);
  await choose(app, toneFile('slow.wav'));
  await expect(app.getByText('Reading slow.wav')).toBeVisible();
  await app.getByRole('button', { name: 'Cancel' }).click();
  await expect(app.getByText('Reading slow.wav')).toBeHidden();
  await expect(app.getByRole('button', { name: 'Open audio' })).toBeFocused();
  expect(await picture(app)).toBe(before);
});

test('stops the measuring worker when a file is cancelled', async ({ page }) => {
  await page.addInitScript(() => {
    const Original = window.Worker;
    const counts = { made: 0, stopped: 0 };
    Object.assign(window, { analysis: counts });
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
        // The second worker, for the file, never gets its audio.
        if (this.#counted && counts.made > 1) return;
        super.postMessage(message, transfer as Transferable[]);
      }
    };
  });
  await page.goto('./');
  await settled(page);
  const counts = () => page.evaluate(() => (window as unknown as { analysis: object }).analysis);
  await expect.poll(counts).toEqual({ made: 1, stopped: 1 });
  await choose(page, toneFile('slow.wav'));
  await expect.poll(counts).toEqual({ made: 2, stopped: 1 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(counts).toEqual({ made: 2, stopped: 2 });
});

test('does not blame the file when measuring fails', async ({ page }) => {
  await page.goto('./');
  await settled(page);
  await page.evaluate(() => {
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(`${url}`.replace(/\.js$/, '-gone.js'), options);
      }
    };
  });
  await choose(page, toneFile());
  await expect(page.getByRole('alert')).toContainText('measuring it failed');
  await expect(sheet(page)).toHaveAccessibleName(/^Ballast/);
});

test('keeps words the person typed when the sound changes', async ({ app }) => {
  await tab(app, 'Words');
  await app.getByRole('textbox', { name: 'Title', exact: true }).fill('Mine');
  await choose(app, toneFile('other.wav'));
  await expect(sheet(app)).toHaveAccessibleName(/^Mine\. .*from other\.wav/);
  await app.getByRole('button', { name: /^other\.wav/ }).click();
  await app.getByRole('menuitem', { name: /^Tidewater/ }).click();
  await expect(sheet(app)).toHaveAccessibleName(/^Mine\. .*from Tidewater, 0:58/);
});

test('keeps changes made while the first sound is still loading', async ({ page }) => {
  await page.addInitScript(() => {
    const Original = window.Worker;
    const held: (() => void)[] = [];
    Object.assign(window, { release: () => held.splice(0).forEach((send) => void send()) });
    window.Worker = class extends Original {
      readonly #held: boolean;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.#held = String(url).includes('analysis');
      }
      override postMessage(message: unknown, transfer?: unknown) {
        const send = () => super.postMessage(message, transfer as Transferable[]);
        if (this.#held) held.push(send);
        else send();
      }
    };
  });
  await page.goto('./');
  await tab(page, 'Words');
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Typed early');
  await tab(page, 'Colour');
  await page.getByRole('radio', { name: 'Kraft' }).click();
  await page.evaluate(() => (window as unknown as { release(): void }).release());
  await expect(sheet(page)).toHaveAccessibleName(/^Typed early\. .*from Ballast/);
  await expect(page.getByRole('radio', { name: 'Kraft' })).toBeChecked();
});

test('sends nothing over the network when a file is read', async ({ app }) => {
  // The sheet can appear before the page has fetched its last font.
  await app.waitForLoadState('networkidle');
  const requests: string[] = [];
  app.on('request', (request) => {
    const url = request.url();
    // The page asks its own site for the code of the measuring worker, by address only.
    const ownCode = request.method() === 'GET' && /\/assets\/[\w.-]+\.js$/.test(url);
    if (!url.startsWith('blob:') && !ownCode) requests.push(`${request.method()} ${url}`);
  });
  await choose(app, toneFile());
  await expect(sheet(app)).toHaveAccessibleName(/^tone\./);
  await app.getByRole('button', { name: 'Play', exact: true }).click();
  await app.getByRole('button', { name: 'Export' }).click();
  await app.getByRole('radio', { name: /^SVG/ }).click();
  await app.getByRole('button', { name: 'Save SVG' }).click();
  await expect(app.getByText(/^Saved tone-headland\.svg/)).toBeVisible();
  expect(requests).toEqual([]);
});
