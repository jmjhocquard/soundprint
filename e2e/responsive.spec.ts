import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { choose, expect, settled, sheet, tab, test, toneFile } from './app.ts';

async function violations(page: Page, except: string[] = []) {
  // Colours are only final once nothing is fading. Awaiting `finished` would throw whenever a
  // transition is cancelled part-way, so wait until none is running.
  const running = () =>
    document.getAnimations().filter((item) => item.playState === 'running').length;
  await expect.poll(() => page.evaluate(running)).toBe(0);
  const { violations } = await new AxeBuilder({ page }).disableRules(except).analyze();
  return violations.map(({ id, nodes }) => `${id}: ${nodes.map((n) => n.target).join(', ')}`);
}

test('has no accessibility violations axe can find, in any panel', async ({ app }) => {
  for (const name of await app.getByRole('tab').allTextContents()) {
    await tab(app, name);
    expect(await violations(app), name).toEqual([]);
  }
  await app.getByRole('button', { name: 'Export' }).click();
  await expect(app.getByRole('dialog', { name: 'Export' })).toBeVisible();
  expect(await violations(app), 'export').toEqual([]);
  await app.keyboard.press('Escape');
  await app.locator('.sound').click();
  await expect(app.getByRole('menu')).toBeVisible();
  // `region` asks for landmarks around page content. An open menu belongs to its button instead.
  expect(await violations(app, ['region']), 'sound menu').toEqual([]);
  await app.keyboard.press('Escape');
});

test.describe('after a file that cannot be read', () => {
  test.use({ expected: [/could not be decoded|Cannot decode/i] });
  test('has no accessibility violations either', async ({ app }) => {
    await choose(app, { name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('nope') });
    await expect(app.getByRole('alert')).toBeVisible();
    // The message leaves the button on the stage within reach.
    await app.getByRole('button', { name: 'Show the sheet alone' }).click({ trial: true });
    expect(await violations(app)).toEqual([]);
  });
});

const SIZES = [
  [320, 640],
  [390, 844],
  [768, 1024],
  [844, 390],
  [1024, 600],
  [1440, 900],
  [1920, 1080],
] as const;

test('shows the whole sheet and the main controls at every window size', async ({ app }) => {
  for (const [width, height] of SIZES) {
    await app.setViewportSize({ width, height });
    const label = `${width} by ${height}`;
    // The sheet refits after the window does.
    await expect
      .poll(
        async () => {
          const bench = await app.locator('.bench').boundingBox();
          const box = await sheet(app).boundingBox();
          if (!bench || !box) return 'missing';
          const inside =
            box.x >= bench.x - 1 &&
            box.y >= bench.y - 1 &&
            box.x + box.width <= bench.x + bench.width + 1 &&
            box.y + box.height <= bench.y + bench.height + 1;
          return inside && box.height > 100 ? 'fits' : JSON.stringify({ bench, box });
        },
        { message: label },
      )
      .toBe('fits');
    const overflow = await app.evaluate(() => {
      const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.documentElement;
      return [scrollWidth - clientWidth, scrollHeight - clientHeight];
    });
    expect(overflow, label).toEqual([0, 0]);
    for (const control of [
      app.getByRole('button', { name: 'Export' }),
      app.getByRole('button', { name: 'Play', exact: true }),
      app.getByRole('button', { name: 'Open audio' }),
      app.getByRole('tab', { name: 'Words' }),
      app.locator('.passage-thumb').last(),
    ]) {
      await expect(control, label).toBeInViewport({ ratio: 1 });
    }
  }
});

test('keeps the sheet in proportion in every format', async ({ app }) => {
  await tab(app, 'Sheet');
  for (const [name, ratio] of [
    [/^Square/, 1],
    [/^2:3/, 2 / 3],
    [/^9:16/, 9 / 16],
  ] as const) {
    await app.getByRole('radio', { name }).click();
    for (const way of ['Portrait', 'Landscape']) {
      await app.getByRole('radio', { name: way }).click();
      await settled(app);
      const box = await sheet(app).boundingBox();
      if (!box) throw new Error('The sheet is not on screen.');
      const wanted = way === 'Portrait' ? ratio : 1 / ratio;
      expect(box.width / box.height / wanted).toBeCloseTo(1, 1);
    }
  }
});

test('never moves a control while it is being pressed', async ({ app }) => {
  // The hint line changes on every press. It must not push the panel about.
  for (const name of await app.getByRole('tab').allTextContents()) {
    await tab(app, name);
    const panel = app.locator('.panels');
    const before = await panel.boundingBox();
    for (const control of await app.locator('.panels [data-hint]').all()) {
      await control.dispatchEvent('focusin');
      expect(await panel.boundingBox(), name).toEqual(before);
    }
  }
});

test('exports from a small window, with the message clear of every control', async ({ app }) => {
  for (const [width, height] of [
    [320, 640],
    [844, 390],
  ] as const) {
    await app.setViewportSize({ width, height });
    await app.getByRole('button', { name: 'Export' }).click();
    const panel = app.getByRole('dialog', { name: 'Export' });
    for (const [option, button] of [
      [/For a screen/, 'Save PNG'],
      [/^SVG/, 'Save SVG'],
    ] as const) {
      await panel.getByRole('radio', { name: option }).click();
      const pending = app.waitForEvent('download');
      await panel.getByRole('button', { name: button }).click();
      await pending;
      const message = panel.getByText(/^Saved /);
      await message.scrollIntoViewIfNeeded();
      await expect(message).toBeInViewport({ ratio: 1 });
    }
    const box = await panel.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true);
    await app.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  }
});

test('keeps everything in the panel inside the panel', async ({ app }) => {
  for (const name of await app.getByRole('tab').allTextContents()) {
    await tab(app, name);
    const outside = await app.locator('.panels').evaluate((panels) => {
      const { right } = panels.getBoundingClientRect();
      return [...panels.querySelectorAll('*')]
        .filter((element) => element.checkVisibility() && !element.closest('.presets'))
        .filter((element) => element.getBoundingClientRect().right > right + 0.5)
        .map((element) => element.outerHTML.slice(0, 90));
    });
    expect(outside, name).toEqual([]);
  }
});

test('gives fingers room on touch screens', async ({ app, isMobile }) => {
  test.skip(!isMobile, 'Only for touch.');
  for (const name of await app.getByRole('tab').allTextContents()) {
    await tab(app, name);
    const small = await app.evaluate(() =>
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

test('reaches every control of a long panel by scrolling', async ({ app }) => {
  await choose(app, toneFile());
  await expect(sheet(app)).toHaveAccessibleName(/^tone\./);
  await tab(app, 'Sheet');
  const last = app.getByRole('slider', { name: 'End', exact: true });
  await last.focus();
  await expect(app.locator('.fader', { has: last })).toBeInViewport({ ratio: 1 });
  await expect(sheet(app)).toBeInViewport({ ratio: 0.9 });
  await last.press('ArrowLeft');
  await settled(app);
  await expect(app.getByRole('textbox', { name: 'End, exact value' })).toHaveValue('1.9');
});

test('keeps the artwork on screen and everything reachable at 400% zoom', async ({ page }) => {
  // What a window 1280 pixels wide has left at that zoom.
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto('./');
  await settled(page);
  const box = await page.locator('.sheet').boundingBox();
  expect(box?.width).toBeGreaterThan(120);
  expect(box?.height).toBeGreaterThan(150);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(320);
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.scrollIntoViewIfNeeded();
  await expect(play).toBeInViewport();
});

test('scrolls the settings with a finger without moving the bars', async ({
  app,
  browserName,
  isMobile,
}) => {
  test.skip(browserName !== 'chromium' || !isMobile, 'Only Chromium can send real touch gestures.');
  await tab(app, 'Shape');
  const relief = app.getByRole('slider', { name: 'Relief' });
  const bar = await app.locator('.fader', { has: relief }).locator('.fader-control').boundingBox();
  if (!bar) throw new Error('No bar.');
  const before = await relief.inputValue();
  const client = await app.context().newCDPSession(app);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
  const swipe = async (dx: number, dy: number) => {
    const [x, y] = [bar.x + bar.width * 0.4, bar.y + bar.height / 2];
    await send('touchStart', x, y);
    for (let i = 1; i <= 10; i++) await send('touchMove', x + (dx * i) / 10, y + (dy * i) / 10);
    await send('touchEnd');
  };
  await swipe(3, -90);
  await expect
    .poll(() => app.locator('.panels').evaluate((element) => element.scrollTop))
    .toBeGreaterThan(30);
  expect(await relief.inputValue()).toBe(before);
  await app.locator('.panels').evaluate((element) => element.scrollTo(0, 0));
  // A sideways drag and a tap do move it.
  await swipe(60, 2);
  const dragged = await relief.inputValue();
  expect(dragged).not.toBe(before);
  await send('touchStart', bar.x + bar.width * 0.2, bar.y + bar.height / 2);
  await send('touchEnd');
  await expect.poll(() => relief.inputValue()).not.toBe(dragged);
});

test('reads a hint under a resting finger without changing the control', async ({
  app,
  browserName,
  isMobile,
}) => {
  test.skip(browserName !== 'chromium' || !isMobile, 'Only Chromium can send real touch gestures.');
  await tab(app, 'Shape');
  const client = await app.context().newCDPSession(app);
  const press = async (target: Locator, ms: number) => {
    const box = await target.boundingBox();
    if (!box) throw new Error('Nothing to press.');
    const [x, y] = [box.x + box.width * 0.7, box.y + box.height / 2];
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await app.waitForTimeout(ms);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const layers = app.getByRole('slider', { name: 'Layers' });
  const bar = app.locator('.fader', { has: layers }).locator('.fader-control');
  const moments = app.getByRole('radio', { name: 'Moments' });
  const before = await layers.inputValue();
  await press(bar, 800);
  await press(moments, 800);
  await expect(app.locator('.info')).toContainText('moment');
  expect(await layers.inputValue()).toBe(before);
  await expect(moments).not.toBeChecked();
  // Taps still work straight after.
  await press(moments, 60);
  await expect(moments).toBeChecked();
  await press(bar, 60);
  await expect.poll(() => layers.inputValue()).not.toBe(before);
});

test('shows what a held control does where there is no room for the hint line', async ({
  app,
  browserName,
  isMobile,
}) => {
  test.skip(browserName !== 'chromium' || !isMobile, 'Only Chromium can send real touch gestures.');
  await app.setViewportSize({ width: 320, height: 640 });
  await tab(app, 'Colour');
  const info = app.locator('.info');
  await expect(info).toBeHidden();
  const client = await app.context().newCDPSession(app);
  const keep = app.getByRole('button', { name: 'Keep colours across presets' });
  await keep.scrollIntoViewIfNeeded();
  const box = await keep.boundingBox();
  if (!box) throw new Error('No button.');
  const touchPoints = [{ x: box.x + 40, y: box.y + 10 }];
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
  await expect(info).toBeVisible();
  const bubble = await info.boundingBox();
  expect((bubble?.x ?? 0) + (bubble?.width ?? 999)).toBeLessThanOrEqual(320);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(info).toBeHidden();
  await expect(keep).toHaveAttribute('aria-pressed', 'false');
});

test('imports, plays and exports on a phone', async ({ app, isMobile }) => {
  test.skip(!isMobile, 'The other suites do this on a desktop.');
  await choose(app, toneFile());
  await expect(sheet(app)).toHaveAccessibleName(/^tone/);
  await settled(app);
  await app.getByRole('button', { name: 'Play', exact: true }).tap();
  await expect(app.getByRole('button', { name: 'Pause' })).toBeVisible();
  await app.getByRole('button', { name: 'Pause' }).tap();
  await app.getByRole('button', { name: 'Export' }).tap();
  const download = app.waitForEvent('download');
  await app.getByRole('button', { name: 'Save PNG' }).tap();
  expect((await download).suggestedFilename()).toMatch(/^tone.*\.png$/);
});
