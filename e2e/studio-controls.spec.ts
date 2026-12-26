import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { drawFrom, toneFile } from './sound.ts';
import {
  drag,
  expect,
  HOME,
  openPanel,
  openPart,
  type Rect,
  settled,
  stage,
  test,
} from './studio.ts';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Settings' });
const undo = (page: Page) => page.getByRole('button', { name: /^Undo/ });
const boxOf = async (what: Locator) => (await what.boundingBox()) as Rect;
/** The bar around a slider, which is what a hand takes hold of. */
const barOf = (page: Page, name: string) => {
  const slider = page.getByRole('slider', { name });
  // What is looked for inside something is looked for from there, so it cannot begin at the panel.
  const fader = panel(page).locator('.fader', { has: slider });
  return {
    slider: panel(page).getByRole('slider', { name }),
    fader,
    bar: fader.locator('.fader-control'),
  };
};

/** Selects the artwork and shows its settings. */
async function selectArt(page: Page): Promise<void> {
  const { x, y, width, height } = await boxOf(page.locator('.desk-sheet'));
  await page.mouse.click(x + width * 0.5, y + height * 0.9);
  await expect(panel(page).getByRole('heading').first()).toHaveText(/^Strata/);
}

test.describe('when something cannot be drawn', () => {
  test.use({ expected: [[/drawing\.worker/, /Failed to load/i], { scope: 'test' }] });

  test('says that the drawing code did not load, and does not wait for it', async ({ page }) => {
    await page.route(/drawing\.worker[\w.-]*\.js$/, (route) => route.abort());
    await page.goto(HOME);
    await expect(page.getByRole('alert')).toContainText('The drawing code did not load');
    await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false');
  });

  test('says that an artwork failed, until it is undone', async ({ page }) => {
    await page.addInitScript(() => {
      const Original = window.Worker;
      window.Worker = class extends Original {
        override postMessage(message: unknown, transfer?: unknown) {
          const text = JSON.stringify(message);
          // Asks for a sound the worker does not have, which is an error inside it.
          const bad = text.includes('"family":"orbit"') && text.includes('"type":"draw"');
          const sent = bad ? { ...(message as object), sound: 'missing' } : message;
          super.postMessage(sent, transfer as Transferable[]);
        }
      };
    });
    await page.goto(HOME);
    await settled(page);
    await openPanel(page, 'Settings');
    await selectArt(page);
    await panel(page)
      .getByRole('combobox', { name: /^Drawing/ })
      .click();
    const samples = page.getByRole('dialog', { name: 'Drawings' });
    await samples.getByRole('combobox', { name: 'Search drawings' }).fill('orbit');
    await samples.locator('.forms-item', { hasText: 'Groove' }).first().click();
    await expect(page.getByRole('alert')).toContainText('could not be drawn');
    await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false');
    await undo(page).click();
    await expect(page.getByRole('alert')).toBeEmpty();
  });
});

test.describe('while it says something', () => {
  // Firefox says itself that it cannot read the file.
  test.use({ expected: [[/could not be decoded/], { scope: 'test' }] });

  test('has nothing that axe finds wrong', async ({ studio }) => {
    await studio.getByLabel('Audio file').setInputFiles({
      ...{ name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('no sound') },
    });
    await expect(studio.getByRole('alert')).toContainText('broken.mp3');
    const { violations } = await new AxeBuilder({ page: studio }).analyze();
    const found = violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target)}`);
    expect(found).toEqual([]);
  });
});

test('keeps the focus on a button that has nothing left to do', async ({ studio, isMobile }) => {
  test.skip(isMobile, 'Phones have no keyboard to speak of.');
  await selectArt(studio);
  await studio.keyboard.press('ArrowRight');
  await undo(studio).focus();
  await studio.keyboard.press('Enter');
  await expect(undo(studio)).toBeDisabled();
  await expect(undo(studio)).toBeFocused();
  await expect(undo(studio)).toHaveAccessibleName('Undo');
});

test('explains controls, and takes a typed number without changing it', async ({
  studio,
  isMobile,
}) => {
  test.skip(isMobile, 'There is no double click on a phone.');
  await selectArt(studio);
  const { slider, fader } = barOf(studio, 'Relief');
  await expect(slider).toHaveAccessibleDescription(/\w+ \w+/);
  // A preset can have set it to something else than it starts from.
  await fader.locator('.fader-label').dblclick({ force: true });
  const before = await slider.inputValue();
  const field = studio.getByRole('textbox', { name: 'Relief, exact value' });
  await field.fill('40');
  await field.press('Tab');
  await expect(slider).toHaveValue('40');
  // A double click selects the number in the field. On the bar it goes back to the start.
  await field.dblclick();
  await expect(slider).toHaveValue('40');
  await fader.locator('.fader-label').dblclick({ force: true });
  await expect(slider).toHaveValue(before);
});

test('keeps the settings of a drawing in groups, and puts back one or all of them', async ({
  studio,
  isMobile,
}) => {
  await selectArt(studio);
  const settings = panel(studio);
  const group = settings.getByRole('region', { name: 'Ridges' });
  const relief = group.getByRole('slider', { name: 'Relief' });
  const exact = (name: string) => group.getByRole('textbox', { name: `${name}, exact value` });
  // A preset can have set them to something else than the drawing starts from.
  const all = group.getByRole('button', { name: 'Reset Ridges' });
  if (await all.isVisible()) await all.click();
  await expect(all).toBeHidden();
  const start = await relief.inputValue();
  await exact('Relief').fill('41');
  await exact('Smoothing').fill('17');
  await exact('Smoothing').press('Tab');
  // The arrow of one setting leaves the other alone, and the focus stays with the bar.
  await group.getByRole('button', { name: /^Reset Relief to/ }).click();
  await expect(relief).toHaveValue(start);
  await expect(relief).toBeFocused();
  await expect(exact('Smoothing')).toHaveValue('17%');
  await expect(group.getByRole('button', { name: /^Reset Relief to/ })).toBeHidden();
  // That was a step of its own.
  await undo(studio).click();
  await expect(relief).toHaveValue('41');
  // Folded away it says what it is set to, and can still be put back.
  const head = group.getByRole('button', { name: 'Ridges', exact: true });
  await head.click();
  await expect(group).toContainText('Relief 41%, Smoothing 17%');
  await expect(relief).toBeHidden();
  await all.click();
  await expect(all).toBeHidden();
  await expect(head).toBeFocused();
  await expect(group).not.toContainText('Relief 41%');
  if (isMobile) return;
  await studio.keyboard.press('Enter');
  await expect(relief).toHaveValue(start);
});

test('puts back how the sound is read, and nothing else', async ({ studio }) => {
  await selectArt(studio);
  const settings = panel(studio);
  const relief = settings.getByRole('textbox', { name: 'Relief, exact value' });
  await relief.fill('41');
  await relief.press('Tab');
  await settings.getByRole('tab', { name: 'Sound', exact: true }).click();
  const group = settings.getByRole('region', { name: 'Reading' });
  const all = group.getByRole('button', { name: 'Reset Reading' });
  const contrast = group.getByRole('textbox', { name: 'Contrast, exact value' });
  await contrast.fill('3');
  await contrast.press('Tab');
  await all.click();
  await expect(all).toBeHidden();
  await expect(group.getByRole('button', { name: /^Reset / })).toHaveCount(0);
  await expect(group.getByRole('button', { name: 'Reading', exact: true })).toBeFocused();
  await settings.getByRole('tab', { name: 'Drawing', exact: true }).click();
  await expect(relief).toHaveValue('41%');
});

test('lists every shortcut, and leads to the guide and the source', async ({
  studio,
  isMobile,
}) => {
  const help = studio.getByRole('dialog', { name: 'Help and shortcuts' });
  if (!isMobile) {
    await stage(studio).focus();
    await studio.keyboard.press('?');
    await expect(help).toBeVisible();
    await studio.keyboard.press('Escape');
    await expect(help).toBeHidden();
  }
  await studio.locator('.header .sound').click();
  await studio.getByRole('menuitem', { name: 'Help and shortcuts' }).click();
  await expect(help.getByText('Move ten times as far')).toBeVisible();
  const source = help.getByRole('link', { name: 'Source code' });
  await expect(source).toHaveAttribute('target', '_blank');
  await expect(source).toHaveAttribute('href', /github\.com\/jmjhocquard\/soundprint$/);
  const licences = await help
    .getByRole('link', { name: 'Licences of others' })
    .getAttribute('href');
  expect((await studio.request.get(new URL(licences ?? '', studio.url()).href)).ok()).toBe(true);
  const { violations } = await new AxeBuilder({ page: studio }).analyze();
  expect(violations.map(({ id }) => id)).toEqual([]);
});

test('keeps drawing while a slider is dragged', async ({ studio, isMobile }) => {
  test.skip(isMobile, 'One pointer is enough for this.');
  await selectArt(studio);
  const { bar } = barOf(studio, 'Relief');
  await bar.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await boxOf(bar);
  await studio.evaluate(() => {
    const seen = { jobs: 0, answers: 0 };
    Object.assign(window, { seen });
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: { type?: string }) {
      if (message.type === 'draw') {
        seen.jobs++;
        this.addEventListener('message', () => seen.answers++, { once: true });
      }
      post.call(this, message);
    } as typeof post;
  });
  await studio.mouse.move(x + 20, y + height / 2);
  await studio.mouse.down();
  const end = Date.now() + 2000;
  for (let i = 0; Date.now() < end; i++) {
    await studio.mouse.move(x + 20 + ((i * 3) % (width - 40)), y + height / 2);
    await studio.waitForTimeout(12);
  }
  const { jobs, answers } = await studio.evaluate(
    () => (window as unknown as { seen: { jobs: number; answers: number } }).seen,
  );
  await studio.mouse.up();
  // However slow the machine is, only one job is on its way, and the sheet follows the hand.
  expect(jobs).toBeGreaterThan(2);
  expect(answers).toBeGreaterThanOrEqual(jobs - 1);
  await settled(studio);
  await undo(studio).click();
  await expect(undo(studio)).toBeDisabled();
});

test('settings start at the top when another kind of thing is selected', async ({
  studio,
  isMobile,
}) => {
  const list = studio.locator('.inspector-body');
  const scrolled = () => list.evaluate((element) => element.scrollTop);
  const select = async (name: RegExp) => {
    await openPanel(studio, 'Layers');
    const layers = studio.getByRole('complementary', { name: 'Layers' });
    await layers.getByRole('button', { name }).first().click();
    await openPanel(studio, 'Settings');
  };
  // Low enough that the settings do not fit.
  if (!isMobile) await studio.setViewportSize({ width: 1280, height: 560 });
  const down = async () => {
    await list.evaluate((element) => element.scrollTo(0, 90));
    await expect.poll(scrolled).toBe(90);
  };
  await select(/^Strata/);
  await down();
  await openPart(studio, 'Place');
  await expect.poll(scrolled).toBe(0);
  await down();
  await select(/^Ballast/i);
  await expect.poll(scrolled).toBe(0);
});

test.describe('under a finger', () => {
  test.beforeEach(({ browserName, isMobile }) => {
    test.skip(browserName !== 'chromium' || !isMobile, 'Only Chromium can send real touches.');
  });

  const tap = async (page: Page, target: Locator, ms: number) => {
    const { x, y, width, height } = await boxOf(target);
    const client = await page.context().newCDPSession(page);
    // On the line of the bar. Above it, beside the number, is the arrow that puts it back.
    const touchPoints = [{ x: x + width * 0.7, y: y + height * 0.8 }];
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
    await page.waitForTimeout(ms);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await client.detach();
  };
  const selectByTouch = async (page: Page) => {
    await openPanel(page, 'Layers');
    await page
      .getByRole('complementary', { name: 'Layers' })
      .getByRole('button', { name: /artwork|strata/i })
      .first()
      .click();
    await openPanel(page, 'Settings');
  };

  test('settings scroll without moving the bars, and bars move sideways', async ({ studio }) => {
    await selectByTouch(studio);
    const { slider, bar } = barOf(studio, 'Relief');
    await bar.scrollIntoViewIfNeeded();
    const before = await slider.inputValue();
    const scrolled = () =>
      studio.locator('.inspector-body').evaluate((element) => element.scrollTop);
    const start = await scrolled();
    const { x, y, width, height } = await boxOf(bar);
    const from = [x + width * 0.4, y + height / 2] as const;
    await drag(studio, from, [from[0] + 3, from[1] - 90], { touch: true, steps: 10 });
    await expect.poll(scrolled).toBeGreaterThan(start + 30);
    expect(await slider.inputValue()).toBe(before);
    await bar.scrollIntoViewIfNeeded();
    const now = await boxOf(bar);
    const again = [now.x + width * 0.4, now.y + height / 2] as const;
    await drag(studio, again, [again[0] + 60, again[1] + 2], { touch: true, steps: 10 });
    await expect.poll(() => slider.inputValue()).not.toBe(before);
  });

  test('a resting one reads the hint and changes nothing', async ({ studio }) => {
    await selectByTouch(studio);
    const { slider, bar, fader } = barOf(studio, 'Relief');
    await bar.scrollIntoViewIfNeeded();
    const before = await slider.inputValue();
    const hint = await fader.getAttribute('data-hint');
    await tap(studio, bar, 800);
    await expect(studio.locator('.info')).toContainText(hint ?? 'no hint');
    expect(await slider.inputValue()).toBe(before);
    // A tap still works straight after. On a busy machine one can last long enough to be a rest.
    await expect(async () => {
      await tap(studio, bar, 60);
      expect(await slider.inputValue()).not.toBe(before);
    }).toPass({ timeout: 15_000 });
  });

  test('has room on every control', async ({ studio }) => {
    await drawFrom(studio, toneFile());
    for (const name of ['Settings', 'Layers', 'Sound'] as const) {
      await openPanel(studio, name);
      const small = await studio.evaluate(() =>
        [...document.querySelectorAll('button, [role=radio], [role=tab], [role=switch], input')]
          .filter((element) => element.checkVisibility() && !element.closest('[aria-hidden=true]'))
          .map((element) => ({ element, box: element.getBoundingClientRect() }))
          // Sliders keep a native input for assistive technology, inside a larger bar.
          .filter(({ element, box }) => box.width > 1 && !element.closest('.fader, .passage'))
          .filter(({ box }) => box.width < 24 || box.height < 24)
          .map(({ element, box }) => `${element.className} ${box.width}x${box.height}`),
      );
      expect(small, name).toEqual([]);
    }
  });
});
