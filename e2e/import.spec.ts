import { closeSync, openSync, truncateSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { encodeWav, sine } from '../tests/support/wav.ts';
import { choose, expect, poster, posterMarkup, test, toneFile, wavFile } from './app.ts';

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

test('opens on the finished demo poster', async ({ app }) => {
  await expect(poster(app)).toHaveAccessibleName(
    /^Ballast\. Line poster of ballast \(demo\)\. 0:24, stereo\. Peak −1\.0 dBFS/,
  );
});

test('measures a mono WAV and takes the title from its name', async ({ app }) => {
  await choose(app, toneFile('night_bus.wav'));
  await expect(poster(app)).toHaveAccessibleName(
    'night bus. Line poster of night_bus.wav. 0:02, mono. Peak −6.0 dBFS, RMS −9.0 dBFS.',
  );
  await expect(app.getByLabel('Title')).toHaveValue('night bus');
});

test('keeps both channels when they are in opposite phase', async ({ app }) => {
  const left = sine(1, 44_100, 440, 0.5);
  await choose(app, wavFile('phase.wav', [left, left.map((value) => -value)], 44_100));
  await expect(poster(app)).toHaveAccessibleName(/stereo\. Peak −6\.0 dBFS, RMS −9\.0 dBFS/);
});

test('reads a WAV at its own sample rate', async ({ app }) => {
  // One full scale sample survives only if the decoder does not resample.
  const impulse = new Float32Array(11_025);
  impulse[5000] = 1;
  await choose(app, wavFile('impulse.wav', [impulse], 11_025));
  await expect(poster(app)).toHaveAccessibleName(/1\.000 s|0:01, mono\. Peak 0\.0 dBFS/);
});

test('decodes an MP3', async ({ app }) => {
  await choose(app, fixture('tone.mp3'));
  await expect(poster(app)).toHaveAccessibleName(/tone\.mp3\. 0:02, stereo\. Peak −\d/);
});

test('reads a live recording that does not state its length', async ({ app }) => {
  await choose(app, fixture('live.webm'));
  await expect(poster(app)).toHaveAccessibleName(/live\.webm\. 0:02, mono/);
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
  // The header claims 32 channels, so these 3 MB would decode to 366 MB.
  const bytes = Buffer.from(encodeWav([new Float32Array(1.5e6)], 48_000));
  bytes.writeUInt16LE(32, 22);
  bytes.writeUInt16LE(1, 32);
  await choose(app, { name: 'wide.wav', mimeType: 'audio/wav', buffer: bytes });
  await expect(app.getByRole('alert')).toContainText('too many channels');
  await expect(app.locator('html')).toHaveAttribute('data-decodes', '0');
});

test('starts one decode at a time', async ({ app }) => {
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
  await expect(poster(app)).toHaveAccessibleName(/^three\./);
  await expect(app.locator('html')).toHaveAttribute('data-most', '1');
});

test('draws silence without inventing sound', async ({ app }) => {
  await choose(app, wavFile('silence.wav', [new Float32Array(44_100)], 44_100));
  await expect(poster(app)).toHaveAccessibleName(/Peak −inf dBFS, RMS −inf dBFS/);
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
  await expect(app.getByText('Drop to make a poster')).toBeVisible();
  await app.dispatchEvent('main', 'drop', { dataTransfer: transfer });
  await expect(app.getByText('Drop to make a poster')).toBeHidden();
  await expect(poster(app)).toHaveAccessibleName(/^dropped\./);
});

test.describe('files it cannot use', () => {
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
    test(`explains ${title} and keeps the poster`, async ({ app }) => {
      const before = await posterMarkup(app);
      await choose(app, { name, mimeType: 'audio/wav', buffer });
      await expect(app.getByRole('alert')).toContainText(says);
      expect(await posterMarkup(app)).toBe(before);
      // The next change moves on from the error.
      await app.getByRole('radio', { name: 'Disc' }).click();
      await expect(app.getByRole('alert')).toHaveCount(0);
      await choose(app, toneFile());
      await expect(poster(app)).toHaveAccessibleName(/^tone\./);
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

test('cancels a file in progress and keeps the poster', async ({ app }) => {
  // Hold the decoder so the reading state stays up long enough to act on.
  await app.evaluate(() => {
    OfflineAudioContext.prototype.decodeAudioData = () => new Promise(() => {});
  });
  const before = await posterMarkup(app);
  await choose(app, toneFile('slow.wav'));
  await expect(app.getByText('Reading slow.wav')).toBeVisible();
  await app.getByRole('button', { name: 'Cancel' }).click();
  await expect(app.getByText('Reading slow.wav')).toBeHidden();
  await expect(app.getByRole('button', { name: 'Choose audio' })).toBeFocused();
  expect(await posterMarkup(app)).toBe(before);
});

test('keeps a title the person typed when the sound changes', async ({ app }) => {
  await app.getByLabel('Title').fill('Mine');
  await choose(app, toneFile('other.wav'));
  await expect(poster(app)).toHaveAccessibleName(/^Mine\. Line poster of other\.wav/);
  await app.getByRole('button', { name: 'Use demo' }).click();
  await expect(poster(app)).toHaveAccessibleName(/^Mine\. Line poster of ballast/);
  await expect(app.getByRole('button', { name: 'Choose audio' })).toBeFocused();
});

test('sends nothing over the network when a file is read', async ({ app }) => {
  // The poster can appear before the page has fetched its last font.
  await app.waitForLoadState('networkidle');
  const requests: string[] = [];
  app.on('request', (request) => {
    if (!request.url().startsWith('blob:')) requests.push(request.url());
  });
  await choose(app, toneFile());
  await expect(poster(app)).toHaveAccessibleName(/^tone\./);
  await app.getByRole('button', { name: 'Export SVG' }).click();
  await expect(app.getByText('Exported tone-line.svg')).toBeVisible();
  expect(requests).toEqual([]);
});
