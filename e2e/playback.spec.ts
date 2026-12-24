import type { Page } from '@playwright/test';
import { choose, expect, family, picture, settled, sheet, tab, test, toneFile } from './app.ts';

const clock = async (page: Page) => {
  const [minutes = 0, seconds = 0] = (
    (await page.locator('.clock span').first().textContent()) ?? ''
  )
    .split(':')
    .map(Number);
  return minutes * 60 + seconds;
};
const play = (page: Page) => page.getByRole('button', { name: 'Play', exact: true }).click();
const pause = (page: Page) => page.getByRole('button', { name: 'Pause' }).click();

test('plays, seeks and pauses, and leaves the sheet as it was', async ({ app }) => {
  const still = await picture(app);
  await play(app);
  await expect.poll(() => clock(app)).toBeGreaterThan(0.5);
  await app.getByRole('slider', { name: 'Playback position' }).fill('0.5');
  await expect.poll(() => clock(app)).toBeGreaterThan(23);
  expect(await clock(app)).toBeLessThan(28);
  await pause(app);
  expect(await picture(app)).toBe(still);
  const held = await clock(app);
  await app.waitForTimeout(400);
  expect(await clock(app)).toBe(held);
});

test('prints marks as they are heard, and the whole sheet by the end', async ({ app }) => {
  // How far the picture is from the finished one, as a share of its pixels.
  const distance = (reference: string) =>
    app.locator('.sheet canvas').evaluate(async (element, source) => {
      const size = 200;
      // Both go through an image, because browsers shrink a live canvas with another filter.
      const pixels = async (url: string) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('No canvas.');
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, size, size);
        return context.getImageData(0, 0, size, size).data;
      };
      const a = await pixels((element as HTMLCanvasElement).toDataURL());
      const b = await pixels(source);
      let off = 0;
      for (let i = 0; i < a.length; i += 4) {
        const gap = [0, 1, 2].reduce(
          (sum, c) => sum + Math.abs((a[i + c] as number) - (b[i + c] as number)),
          0,
        );
        if (gap > 90) off++;
      }
      return off / (size * size);
    }, reference);
  await family(app, 'Orbit');
  await settled(app);
  const onScreen = () =>
    app.locator('.sheet canvas').evaluate((element) => (element as HTMLCanvasElement).toDataURL());
  const still = await onScreen();
  await play(app);
  const missingAt = async (time: string) => {
    await app.getByRole('slider', { name: 'Playback position' }).fill(time);
    await app.waitForTimeout(400);
    return distance(still);
  };
  const early = await missingAt('0.1');
  const middle = await missingAt('0.5');
  const late = await missingAt('0.85');
  expect(early).toBeGreaterThan(middle);
  expect(middle).toBeGreaterThan(late);
  expect(early).toBeGreaterThan(late * 2);
  // Going back takes the later marks off again.
  expect(await missingAt('0.1')).toBeGreaterThan(middle);
  await app.getByRole('button', { name: 'Print along' }).click();
  await expect.poll(async () => (await onScreen()) === still).toBe(true);
});

test('loops the chosen passage', async ({ app }) => {
  await choose(app, toneFile());
  await expect(sheet(app)).toHaveAccessibleName(/^tone\./);
  await tab(app, 'Sheet');
  for (const [name, value] of [
    ['Start', '0.5'],
    ['End', '1.1'],
  ] as const) {
    const field = app.getByRole('textbox', { name: `${name}, exact value` });
    await field.fill(value);
    await field.press('Tab');
  }
  // It already shows where play will start.
  expect(await clock(app)).toBeCloseTo(0.5, 1);
  await play(app);
  const heard: number[] = [];
  for (let i = 0; i < 25; i++) {
    heard.push(await clock(app));
    await app.waitForTimeout(80);
  }
  expect(Math.min(...heard)).toBeGreaterThanOrEqual(0.4);
  expect(Math.max(...heard)).toBeLessThanOrEqual(1.2);
  // It went back at least once.
  expect(heard.some((time, i) => i > 0 && time < (heard[i - 1] as number))).toBe(true);
  await expect(app.getByRole('button', { name: 'Pause' })).toBeVisible();
});

test('plays from the space bar, but only on the page itself', async ({ app }) => {
  await app.locator('h1').click();
  await app.keyboard.press('Space');
  await expect(app.getByRole('button', { name: 'Pause' })).toBeVisible();
  await app.keyboard.press('Space');
  await expect(app.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await tab(app, 'Words');
  await app.getByRole('textbox', { name: 'Title', exact: true }).press('Space');
  await expect(app.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});

test('stops one sound before it loads the next', async ({ app }) => {
  await play(app);
  await expect.poll(() => clock(app)).toBeGreaterThan(0.2);
  await choose(app, toneFile());
  await expect(sheet(app)).toHaveAccessibleName(/^tone\./);
  await expect(app.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  expect(await clock(app)).toBe(0);
});

test('says so when a browser cannot play a sound it measured', async ({ page }) => {
  await page.addInitScript(() => {
    const Original = window.Audio;
    window.Audio = class extends Original {
      override set src(_: string) {
        super.src = 'data:audio/wav;base64,AAAA';
      }
    };
  });
  await page.goto('./');
  await settled(page);
  const note = page.getByText('did not play it');
  // Longer than every retry. Nobody has asked to hear it yet, so nothing is said and nothing moves.
  await page.waitForTimeout(1800);
  await expect(note).toBeHidden();
  await play(page);
  await expect(note).toBeVisible();
  // The sheet does not depend on playback.
  await expect(sheet(page)).toHaveAccessibleName(/^Ballast\./);
});

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('moves only the playhead', async ({ app }) => {
    const still = await picture(app);
    await expect(app.getByRole('button', { name: 'Print along' })).toBeDisabled();
    await play(app);
    await expect.poll(() => clock(app)).toBeGreaterThan(0.5);
    expect(await picture(app)).toBe(still);
  });
});

test('stays inside the passage in a hidden tab, where frames stop', async ({ page }) => {
  await page.addInitScript(() => {
    const RealAudio = window.Audio;
    window.Audio = new Proxy(RealAudio, {
      construct(Target, args) {
        const element = Reflect.construct(Target, args) as HTMLAudioElement;
        Object.assign(window, { testAudio: element });
        return element;
      },
    });
  });
  await page.goto('./');
  await settled(page);
  await choose(page, toneFile());
  await expect(sheet(page)).toHaveAccessibleName(/^tone/);
  await settled(page);
  // The passage is the first half of a two second tone.
  await page.getByRole('slider', { name: 'Passage end' }).fill('0.5');
  await settled(page);
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await play(page);
  const latest = await page.evaluate(async () => {
    const { testAudio } = window as unknown as { testAudio: HTMLAudioElement };
    let most = 0;
    for (let i = 0; i < 70; i++) {
      await new Promise((next) => setTimeout(next, 50));
      most = Math.max(most, testAudio.currentTime);
    }
    return { most, playing: !testAudio.paused };
  });
  expect(latest.playing).toBe(true);
  expect(latest.most).toBeGreaterThan(0.5);
  // Browsers report the position about four times a second.
  expect(latest.most).toBeLessThan(1.6);
});
