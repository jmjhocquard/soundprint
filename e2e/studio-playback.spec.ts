import type { Page } from '@playwright/test';
import { bar, choice, clock, drawFrom, toneFile } from './sound.ts';
import { expect, HOME, openPanel, settled, test } from './studio.ts';

test.use({ panel: 'Sound' });

const play = (page: Page) => bar(page).getByRole('button', { name: 'Play', exact: true });
const pause = (page: Page) => bar(page).getByRole('button', { name: 'Pause' });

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
