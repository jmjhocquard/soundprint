import type { Locator, Page } from '@playwright/test';
import { bar, choice, clock, documentOf, drawFrom, player, toneFile } from './sound.ts';
import { expect, HOME, openPanel, settled, test } from './studio.ts';

test.use({ panel: 'Sound' });

const play = (page: Page) => player(page).getByRole('button', { name: 'Play', exact: true });
const pause = (page: Page) => player(page).getByRole('button', { name: 'Pause' });

test('goes to a place in the sound', async ({ studio }) => {
  await play(studio).click();
  await bar(studio).getByRole('slider', { name: 'Playback position' }).fill('0.5');
  await expect.poll(() => clock(studio)).toBeGreaterThan(22);
  expect(await clock(studio)).toBeLessThan(28);
  await pause(studio).click();
});

test('loops the chosen passage', async ({ studio }) => {
  await drawFrom(studio, toneFile());
  await bar(studio).getByRole('slider', { name: 'Passage start' }).fill('0.25');
  await bar(studio).getByRole('slider', { name: 'Passage end' }).fill('0.55');
  await settled(studio);
  // It already shows where play will start.
  expect(await clock(studio)).toBeCloseTo(0.5, 1);
  await play(studio).click();
  const heard: number[] = [];
  for (let i = 0; i < 25; i++) {
    heard.push(await clock(studio));
    await studio.waitForTimeout(80);
  }
  expect(Math.min(...heard)).toBeGreaterThanOrEqual(0.4);
  expect(Math.max(...heard)).toBeLessThanOrEqual(1.2);
  // It went back at least once.
  expect(heard.some((time, i) => i > 0 && time < (heard[i - 1] as number))).toBe(true);
  await expect(pause(studio)).toBeVisible();
});

test('plays a passage once, more quietly or not at all, and keeps the choice', async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    const RealAudio = window.Audio;
    const made: HTMLAudioElement[] = [];
    Object.assign(window, { made });
    window.Audio = new Proxy(RealAudio, {
      construct(Target, args) {
        const element = Reflect.construct(Target, args) as HTMLAudioElement;
        made.push(element);
        return element;
      },
    });
  });
  const heard = () =>
    page.evaluate(() => {
      const { made } = window as unknown as { made: HTMLAudioElement[] };
      const last = made.filter(({ src }) => src).at(-1) as HTMLAudioElement;
      return {
        volume: Number(last.volume.toFixed(2)),
        muted: last.muted,
        playing: made.filter(({ paused }) => !paused).length,
      };
    });
  await page.goto(HOME);
  await settled(page);
  await openPanel(page, 'Sound');
  await drawFrom(page, toneFile());
  // Nothing plays that nobody has started.
  expect(await heard()).toEqual({ volume: 1, muted: false, playing: 0 });
  await player(page).getByRole('button', { name: 'Listening', exact: true }).click();
  const popup = page.getByRole('dialog', { name: 'Listening' });
  await popup.getByRole('textbox', { name: 'Volume, exact value' }).fill('40');
  await expect.poll(heard).toMatchObject({ volume: 0.4, muted: false });
  await popup.getByRole('switch', { name: 'Mute' }).click();
  await popup.getByRole('switch', { name: 'Repeat' }).click();
  await expect.poll(heard).toMatchObject({ volume: 0.4, muted: true });
  await page.keyboard.press('Escape');
  await expect(player(page).getByRole('button', { name: 'Listening, muted' })).toBeVisible();

  await bar(page).getByRole('slider', { name: 'Passage end' }).fill('0.5');
  await settled(page);
  await play(page).click();
  await expect(pause(page)).toBeVisible();
  await expect(play(page)).toBeVisible();
  expect(await clock(page)).toBe(0);
  // It stays stopped, also after the time in which loading would be tried again.
  await page.waitForTimeout(1200);
  expect((await heard()).playing).toBe(0);
  await expect(play(page)).toBeVisible();
  // And again from the start, as often as somebody asks for it.
  await play(page).click();
  await expect.poll(() => clock(page)).toBeGreaterThan(0.1);
  await pause(page).click();
  // One press is enough with the playhead at the very end, or beyond a passage made shorter.
  await bar(page).getByRole('slider', { name: 'Playback position' }).fill('0.5');
  await bar(page).getByRole('slider', { name: 'Passage end' }).fill('0.4');
  await settled(page);
  await play(page).click();
  await expect.poll(() => clock(page)).toBeGreaterThan(0.1);

  await page.reload();
  await settled(page);
  await openPanel(page, 'Sound');
  await expect.poll(heard).toEqual({ volume: 0.4, muted: true, playing: 0 });
});

test('looks closer at the sound, and keeps the playhead in sight', async ({ studio }) => {
  const [closer, wider] = ['Look closer at the sound', 'Show more of the sound'].map((name) =>
    bar(studio).getByRole('button', { name }),
  ) as [Locator, Locator];
  const seek = bar(studio).getByRole('slider', { name: 'Playback position' });
  const frame = studio.locator('.tape-window');
  const facts = () =>
    studio.evaluate(() => {
      const box = (name: string) =>
        (document.querySelector(name) as Element).getBoundingClientRect();
      const [outer, wave, canvas, head] = [
        '.tape-window',
        '.wave',
        '.wave canvas',
        '.playhead',
      ].map(box) as [DOMRect, DOMRect, DOMRect, DOMRect];
      return {
        times: Math.round((wave.width / outer.width) * 10) / 10,
        // The picture is no longer than what is seen of it, and lies where one looks.
        fits: canvas.width <= outer.width + 1 && canvas.left >= outer.left - 1,
        head: head.left >= outer.left - 3 && head.right <= outer.right + 3,
      };
    });
  await expect(wider).toBeDisabled();
  await seek.fill('0.7');
  await closer.click();
  await expect.poll(facts).toEqual({ times: 2, fits: true, head: true });
  await closer.click();
  await closer.click();
  await expect.poll(async () => (await facts()).times).toBeGreaterThan(7.8);
  await expect.poll(facts).toMatchObject({ fits: true, head: true });
  await expect(closer).toBeDisabled();

  // The page turns when the playhead leaves it.
  await play(studio).click();
  const start = await frame.evaluate((one) => one.scrollLeft);
  await expect
    .poll(() => frame.evaluate((one) => one.scrollLeft), { timeout: 15_000 })
    .toBeGreaterThan(start + 20);
  expect((await facts()).head).toBe(true);
  await pause(studio).click();
  // The passage is chosen in the same way, only more exactly.
  await bar(studio).getByRole('slider', { name: 'Passage start' }).fill('0.25');
  await settled(studio);
  expect((await documentOf(studio)).range.from).toBeCloseTo(0.25, 3);
  for (let i = 0; i < 3; i++) await wider.click();
  await expect.poll(facts).toEqual({ times: 1, fits: true, head: true });
});

test('stops one sound before it loads the next', async ({ studio }) => {
  await play(studio).click();
  await expect.poll(() => clock(studio)).toBeGreaterThan(0.2);
  await drawFrom(studio, toneFile());
  await expect(play(studio)).toBeVisible();
  expect(await clock(studio)).toBe(0);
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
  await page.goto(HOME);
  await settled(page);
  await openPanel(page, 'Sound');
  const note = page.getByText('did not play it');
  // Longer than every retry. Nobody has asked to hear it yet, so nothing is said and nothing moves.
  await page.waitForTimeout(1800);
  await expect(note).toBeHidden();
  await play(page).click();
  await expect(note).toBeVisible();
  // The sheet does not depend on playback.
  await expect(choice(page, 'Ballast')).toBeVisible();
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
  await page.goto(HOME);
  await settled(page);
  await openPanel(page, 'Sound');
  await drawFrom(page, toneFile());
  // The passage is the first half of a two second tone.
  await bar(page).getByRole('slider', { name: 'Passage end' }).fill('0.5');
  await settled(page);
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await play(page).click();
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
