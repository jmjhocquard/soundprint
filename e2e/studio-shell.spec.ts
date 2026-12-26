import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { drawFrom, player, toneFile } from './sound.ts';
import { drag, expect, openPanel, openPart, type Rect, settled, stage, test } from './studio.ts';

const SIZES = (
  '320x640 375x667 390x844 430x932 768x1024 667x375 844x390 932x430 ' +
  '1024x768 1024x1366 1280x800 1440x900 1920x1080 2560x1440'
)
  .split(' ')
  .map((size) => size.split('x').map(Number) as [number, number]);

const boxOf = async (page: Page, selector: string) =>
  (await page.locator(selector).boundingBox()) as Rect;
const panels = {
  Presets: (page: Page) => page.getByRole('complementary', { name: 'Presets' }),
  Settings: (page: Page) => page.getByRole('complementary', { name: 'Settings' }),
  Layers: (page: Page) => page.getByRole('complementary', { name: 'Layers' }),
  Sound: (page: Page) => page.getByRole('region', { name: 'Passage', exact: true }),
};
const NAMES = Object.keys(panels) as (keyof typeof panels)[];

/** What sticks out of the window, or lies on something else. */
const wrong = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > innerWidth) found.push(`the page is ${root.scrollWidth} wide`);
    const seen = (element: Element) => {
      const { x, y, right, bottom, width, height } = element.getBoundingClientRect();
      return width > 0 && height > 0 ? { x, y, right, bottom } : null;
    };
    for (const button of document.querySelectorAll('.header button, .dock button')) {
      const box = seen(button);
      const name = button.getAttribute('aria-label') ?? button.textContent;
      if (!box) continue;
      if (box.x < -0.5 || box.right > innerWidth + 0.5) found.push(`${name} is cut off`);
      const at = document.elementFromPoint((box.x + box.right) / 2, (box.y + box.bottom) / 2);
      if (!at || !button.contains(at)) found.push(`${name} is covered`);
    }
    const parts = [
      '.header',
      '.desk-stage',
      '.desk-side',
      '.desk-inspector',
      '.desk-sound',
      '.desk-tools',
      '.dock',
    ]
      .map((name) => ({ name, box: document.querySelector(name) }))
      .flatMap(({ name, box }) => {
        const place = box && seen(box);
        return place ? [{ name, ...place }] : [];
      });
    for (const [i, a] of parts.entries()) {
      if (a.bottom > innerHeight + 0.5 || a.right > innerWidth + 0.5)
        found.push(`${a.name} sticks out`);
      for (const b of parts.slice(i + 1)) {
        const across = Math.min(a.right, b.right) - Math.max(a.x, b.x);
        const down = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
        if (across > 1 && down > 1) found.push(`${a.name} lies on ${b.name}`);
      }
    }
    // Panels scroll down, never sideways.
    for (const name of ['.inspector-body', '.preset-panel-list', '.layers', '.desk-sound']) {
      const panel = document.querySelector(name);
      if (panel && seen(panel) && panel.scrollWidth > panel.clientWidth + 1) {
        found.push(`${name} scrolls sideways`);
      }
    }
    return found;
  });

/** Where the sheet does not fit its stage. Both are measured at the same moment. */
const misfit = (page: Page, least: number) =>
  page.evaluate((least) => {
    const box = (name: string) => (document.querySelector(name) as Element).getBoundingClientRect();
    const [sheet, stage] = [box('.desk-sheet'), box('.desk-stage')];
    const found: string[] = [];
    if (sheet.left < stage.left) found.push(`starts at ${sheet.left}, not ${stage.left}`);
    if (sheet.bottom > stage.bottom) found.push(`ends at ${sheet.bottom}, not ${stage.bottom}`);
    const side = Math.min(sheet.width, sheet.height);
    if (side <= least) found.push(`is only ${side} across`);
    return found;
  }, least);

test('shows the sheet and reaches every panel at every size of window', async ({ studio }) => {
  test.slow();
  for (const [width, height] of SIZES) {
    await studio.setViewportSize({ width, height });
    for (const name of NAMES) {
      const label = `${name} at ${width} by ${height}`;
      await openPanel(studio, name);
      await expect(panels[name](studio), label).toBeVisible();
      await expect.poll(() => wrong(studio), { message: label }).toEqual([]);
      // The sheet is fitted a moment after the window has changed.
      await expect
        .poll(() => misfit(studio, width < 640 ? 90 : 160), { message: label })
        .toEqual([]);
    }
    const dock = studio.getByRole('navigation', { name: 'Panels' });
    if (!(await dock.isVisible())) continue;
    // Pressed again, the open one closes and the sheet takes its room.
    const before = await boxOf(studio, '.desk-stage');
    await dock.getByRole('button', { name: 'Sound' }).click();
    await expect
      .poll(async () => {
        const now = await boxOf(studio, '.desk-stage');
        return now.width * now.height;
      })
      .toBeGreaterThan(before.width * before.height);
    for (const name of NAMES) {
      if (name !== 'Sound') await expect(panels[name](studio)).toBeHidden();
    }
    // What is left of the sound is one line, with what it takes to hear it.
    await expect(player(studio).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await expect(studio.getByRole('slider', { name: 'Passage start' })).toBeHidden();
    expect((await boxOf(studio, '.desk-sound')).height).toBeLessThanOrEqual(56);
  }
});

test('is as small as a window zoomed to 400%, and still reaches everything', async ({ studio }) => {
  await studio.setViewportSize({ width: 320, height: 256 });
  await openPanel(studio, 'Settings');
  const sideways = () =>
    studio.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await sideways()).toBe(0);
  await openPart(studio, 'Print');
  await panels.Settings(studio).getByRole('radio', { checked: true }).first().click();
  await openPanel(studio, 'Layers');
  await panels
    .Layers(studio)
    .getByRole('button', { name: /artwork|strata/i })
    .first()
    .click();
  await openPanel(studio, 'Settings');
  await openPart(studio, 'Place');
  await expect(panels.Settings(studio).getByRole('button', { name: 'Position' })).toBeVisible();
  expect(await sideways()).toBe(0);
});

test('makes panels larger, closes them and brings them back', async ({ studio, isMobile }) => {
  const vertical = isMobile;
  const [label, selector] = vertical
    ? ['Height of the panel', '.desk-inspector']
    : ['Width of the panels', '.desk-column'];
  const edge = studio.getByRole('separator', { name: label });
  const size = async () => (await boxOf(studio, selector))[vertical ? 'height' : 'width'];
  const before = await size();
  await edge.press(vertical ? 'ArrowUp' : 'ArrowLeft');
  await expect.poll(size).toBe(before + 16);
  const { x, y, width, height } = (await edge.boundingBox()) as Rect;
  const from = [x + width / 2, y + (vertical ? height / 2 : 60)] as const;
  const to = vertical ? ([from[0], from[1] - 50] as const) : ([from[0] - 50, from[1]] as const);
  await drag(studio, from, to, { touch: isMobile });
  await expect.poll(size).toBe(before + 66);
  await expect(edge).toHaveAttribute('aria-valuenow', String(before + 66));

  await studio.reload();
  await settled(studio);
  expect(await size()).toBe(before + 66);

  await edge.press('Enter');
  await expect(panels.Settings(studio)).toBeHidden();
  await expect(edge).toBeHidden();
  if (vertical) return;
  await expect(panels.Layers(studio)).toBeHidden();
  await expect(stage(studio)).toBeFocused();
  await studio.reload();
  await settled(studio);
  await expect(panels.Settings(studio)).toBeHidden();
  await studio.getByRole('button', { name: 'Show settings' }).click();
  await expect(studio.getByRole('button', { name: 'Close settings' })).toBeFocused();
  await studio.getByRole('button', { name: 'Show presets and layers' }).click();
  await studio.getByRole('button', { name: 'Close presets and layers' }).click();
  await expect(panels.Layers(studio)).toBeHidden();
  await stage(studio).press('Shift+L');
  await expect(panels.Layers(studio)).toBeVisible();
});

test('shares the column between its two panels', async ({ studio, isMobile }) => {
  test.skip(isMobile, 'A phone shows one panel at a time.');
  const edge = studio.getByRole('separator', { name: 'Height of the presets and layers' });
  const height = async (selector: string) => (await boxOf(studio, selector)).height;
  const [upper, lower] = [await height('.desk-side'), await height('.desk-inspector')];
  await edge.press('ArrowDown');
  await expect.poll(() => height('.desk-side')).toBe(upper + 16);
  expect(await height('.desk-inspector')).toBe(lower - 16);
  // One that is closed leaves its room to the other.
  await edge.press('Enter');
  await expect(panels.Layers(studio)).toBeHidden();
  await expect(edge).toBeHidden();
  await expect.poll(() => height('.desk-inspector')).toBeGreaterThan(upper + lower - 1);
  await studio.getByRole('button', { name: 'Show presets and layers' }).click();
  await studio.getByRole('button', { name: 'Close settings' }).click();
  await expect.poll(() => height('.desk-side')).toBeGreaterThan(upper + lower - 1);
});

test('joins the passage to the sheet, whatever happens to either', async ({ studio }) => {
  /** How far the corners of the paper between them are from both, in pixels. Null when there is none. */
  const apart = () =>
    studio.evaluate(() => {
      const path = document.querySelector<SVGPathElement>('.neck path');
      if (!path) return null;
      const box = (one: Element | null | undefined) => (one as Element).getBoundingClientRect();
      const stage = box(document.querySelector('.desk-stage'));
      const sheet = box(document.querySelector('.desk-sheet'));
      const wave = box(document.querySelector('.wave'));
      const ends = [...document.querySelectorAll<HTMLInputElement>('.passage input')].map(
        ({ value }) => wave.left + Number(value) * wave.width - stage.left,
      );
      // M a 0 C .. c tall v H d v C .. b 0 Z
      const at = (path.getAttribute('d') ?? '').match(/-?[\d.]+(e-?\d+)?/g)?.map(Number) ?? [];
      const [a, c, tall, d, b] = [at[0], at[6], at[7], at[9], at.at(-2)];
      return [
        [a, ends[0]],
        [b, ends[1]],
        [c, sheet.left - stage.left],
        [d, sheet.right - stage.left],
        [tall, sheet.top - stage.top],
      ].map(([is, ought]) => Math.round(Math.abs((is as number) - (ought as number))));
    });
  const joined = () => expect.poll(apart).toEqual([0, 0, 0, 0, 0]);
  await openPanel(studio, 'Sound');
  await joined();
  await studio.getByRole('slider', { name: 'Passage end' }).fill('0.7');
  await studio.getByRole('slider', { name: 'Passage start' }).fill('0.3');
  await joined();
  // Moved down, the sheet draws more of it out. Up and out of sight, it takes it along.
  await stage(studio).focus();
  for (let i = 0; i < 2; i++) await studio.keyboard.press('ArrowUp');
  await joined();
  for (let i = 0; i < 6; i++) await studio.keyboard.press('ArrowDown');
  await expect.poll(apart).toBeNull();
  await studio.keyboard.press('0');
  await joined();
  await studio.keyboard.press('p');
  await expect(studio.getByRole('button', { name: 'Back to editing' })).toBeVisible();
  await expect.poll(apart).toBeNull();
});

test('zooms with two fingers and moves the view with them', async ({
  studio,
  isMobile,
  browserName,
}) => {
  test.skip(!isMobile || browserName !== 'chromium', 'Only the phone has fingers.');
  const session = await studio.context().newCDPSession(studio);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: [number, number][]) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  const area = await boxOf(studio, '.desk-stage');
  const [cx, cy] = [area.x + area.width / 2, area.y + area.height / 2];
  const sheet = () => boxOf(studio, '.desk-sheet');
  const before = await sheet();
  await send('touchStart', [[cx - 40, cy]]);
  await send('touchStart', [
    [cx - 40, cy],
    [cx + 40, cy],
  ]);
  for (let i = 1; i <= 5; i++) {
    await send('touchMove', [
      [cx - 40 - i * 8, cy],
      [cx + 40 + i * 8, cy],
    ]);
  }
  await expect.poll(async () => (await sheet()).width / before.width).toBeCloseTo(2, 1);
  const zoomed = await sheet();
  // The middle of the two fingers stays where it was on the sheet.
  expect(zoomed.x + zoomed.width / 2).toBeCloseTo(before.x + before.width / 2, 0);
  for (let i = 1; i <= 5; i++) {
    await send('touchMove', [
      [cx - 80 + i * 6, cy + i * 4],
      [cx + 80 + i * 6, cy + i * 4],
    ]);
  }
  await expect.poll(async () => Math.round((await sheet()).x - zoomed.x)).toBe(30);
  expect(Math.round((await sheet()).y - zoomed.y)).toBe(20);
  await send('touchEnd', []);
  // Nothing on the sheet was touched by that.
  await expect(studio.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await expect(studio.locator('.mark-selected')).toHaveCount(0);
});

test('has nothing that axe finds wrong, in any panel', async ({ studio, isMobile }) => {
  for (const [width, height] of isMobile
    ? ([
        [390, 844],
        [844, 390],
      ] as const)
    : ([
        [1440, 900],
        [768, 1024],
      ] as const)) {
    await studio.setViewportSize({ width, height });
    for (const name of NAMES) {
      await openPanel(studio, name);
      const { violations } = await new AxeBuilder({ page: studio }).analyze();
      expect(
        violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(', ')}`),
        `${name} at ${width}`,
      ).toEqual([]);
    }
  }
});

test('gives a long name only the room that the tools leave', async ({ studio, isMobile }) => {
  test.skip(isMobile, 'The window takes several widths here.');
  await drawFrom(studio, toneFile(`${'Field recording at platform fourteen, '.repeat(2)}.wav`));
  for (const width of [900, 768, 640, 390]) {
    await studio.setViewportSize({ width, height: 960 });
    await expect(studio.locator('header .header-name')).toBeVisible();
    const over = await studio.locator('header').evaluate((header) => {
      const seen = [...header.querySelectorAll('button')]
        .map((button) => ({ button, box: button.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0);
      const names = seen.flatMap(({ button, box }, index) =>
        seen
          .slice(index + 1)
          .filter(({ box: next }) => next.left < box.right - 1)
          .map(({ button: next }) => `${button.ariaLabel} under ${next.ariaLabel}`),
      );
      const caret = header.querySelector('.sound svg')?.getBoundingClientRect().width;
      return { names, caret };
    });
    expect(over, `${width} wide`).toEqual({ names: [], caret: 12 });
  }
});

test('keeps the sheet in sight while it is exported from a phone', async ({ studio }) => {
  for (const [width, height] of [
    [390, 844],
    [844, 390],
  ] as const) {
    await studio.setViewportSize({ width, height });
    await openPanel(studio, 'Settings');
    await settled(studio);
    await studio.getByRole('button', { name: 'Export' }).click();
    const panel = studio.getByRole('dialog', { name: 'Export' });
    await expect(panel.getByRole('button', { name: 'Save PNG' })).toBeInViewport({ ratio: 1 });
    await expect
      .poll(async () => {
        const [sheet, over] = [
          await boxOf(studio, '.desk-sheet'),
          (await panel.boundingBox()) as Rect,
        ];
        const across =
          Math.min(sheet.x + sheet.width, over.x + over.width) - Math.max(sheet.x, over.x);
        const down =
          Math.min(sheet.y + sheet.height, over.y + over.height) - Math.max(sheet.y, over.y);
        return (Math.max(0, across) * Math.max(0, down)) / (sheet.width * sheet.height);
      })
      .toBeLessThan(0.2);
    await studio.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  }
});

test('shows all layers of a new sheet, and keeps the sound in sight while a drawing is chosen', async ({
  studio,
  isMobile,
}) => {
  test.skip(isMobile, 'Both panels are beside the sheet only in a wide window.');
  await openPanel(studio, 'Layers');
  const list = studio.getByRole('complementary', { name: 'Layers' });
  for (const name of ['Attacks 192', 'Strata, cutouts']) {
    await expect(list.locator('.layer-name', { hasText: name })).toBeInViewport({ ratio: 0.99 });
  }
  await expect(list.getByRole('button', { name: /^Not in this layout/ })).toBeInViewport({
    ratio: 0.99,
  });
  const cut = () => list.locator('.layers').evaluate((one) => one.scrollHeight - one.clientHeight);
  expect(await cut()).toBeLessThanOrEqual(0);
  // A height of one's own stays after a reload, even the least there is.
  const edge = studio.getByRole('separator', { name: 'Height of the presets and layers' });
  await edge.focus();
  await edge.press('Home');
  await expect(edge).toHaveAttribute('aria-valuenow', '132');
  await studio.setViewportSize({ width: 1440, height: 1300 });
  await studio.reload();
  await settled(studio);
  await expect(edge).toHaveAttribute('aria-valuenow', /^1[3-9]\d$|^20\d$/);
  await edge.dblclick();
  await expect.poll(cut).toBeLessThanOrEqual(0);

  await studio.setViewportSize({ width: 1440, height: 900 });
  await list.locator('.layer-name', { hasText: 'Strata, cutouts' }).click();
  await studio.getByRole('combobox', { name: /^Drawing/ }).click();
  const drawings = (await studio.getByRole('dialog', { name: 'Drawings' }).boundingBox()) as Rect;
  const sound = await boxOf(studio, '.desk-sound');
  expect(drawings.y).toBeGreaterThanOrEqual(sound.y + sound.height);
});

test('shows the whole sound when it is folded, however closely it was looked at', async ({
  studio,
  isMobile,
}) => {
  test.skip(!isMobile, 'It folds only on a small screen.');
  const dock = studio.getByRole('navigation', { name: 'Panels' });
  const wide = () =>
    studio.evaluate(() => {
      const [long, seen] = ['.wave', '.tape-window'].map(
        (one) => document.querySelector(one)?.clientWidth ?? 0,
      ) as [number, number];
      return long / seen;
    });
  await openPanel(studio, 'Sound');
  await studio.getByRole('button', { name: 'Look closer at the sound' }).click();
  await expect.poll(wide).toBeGreaterThan(1.8);
  await dock.getByRole('button', { name: 'Sound' }).click();
  await expect.poll(wide).toBe(1);
  await dock.getByRole('button', { name: 'Sound' }).click();
  await expect.poll(wide).toBeGreaterThan(1.8);
});

test('has the tools, or a menu with all of them, on a phone held sideways', async ({ studio }) => {
  await studio.setViewportSize({ width: 844, height: 390 });
  const tools = studio.getByRole('toolbar', { name: 'Tools' });
  const add = studio.getByRole('button', { name: 'Add', exact: true });
  await expect(tools).toBeVisible();
  await expect(add).toBeHidden();
  await studio.setViewportSize({ width: 667, height: 375 });
  await expect(tools).toBeHidden();
  await add.click();
  for (const item of await studio.getByRole('menuitem').all()) {
    await expect(item).toBeInViewport({ ratio: 0.99 });
  }
});

for (const motion of ['no-preference', 'reduce'] as const) {
  test.describe(`one piece of paper (motion: ${motion})`, () => {
    test.use({ contextOptions: { reducedMotion: motion } });

    test('never comes apart, not even for a frame', async ({ studio, isMobile }) => {
      /** Looks after each frame at what was painted in it, until it is asked what was wrong. */
      const watch = () =>
        studio.evaluate(() => {
          const box = (one: string) => document.querySelector(one)?.getBoundingClientRect();
          const colour = (one: string, name: string) => {
            const element = document.querySelector(one);
            return element && getComputedStyle(element).getPropertyValue(name);
          };
          const wrong = new Set<string>();
          const near = (what: string, is = 0, wanted = 0) => {
            if (Math.abs(is - wanted) > 1.5) wrong.add(`${what}: ${is}, not ${wanted}`);
          };
          let frames = 0;
          const look = () => {
            frames++;
            const [stage, sheet, tape, wave] = [
              ...['.desk-stage', '.desk-sheet', '.tape-window', '.wave'],
            ].map(box);
            const canvas = document.querySelector<HTMLCanvasElement>('.desk-canvas');
            if (!stage || !sheet || !tape || !wave || !canvas) return;
            const density = Math.min(3, devicePixelRatio || 1);
            near('width of the drawing', canvas.width / density, stage.width);
            near('height of the drawing', canvas.height / density, stage.height);
            const path = document.querySelector('.neck path')?.getAttribute('d');
            if (!path) return;
            const [top, , , , foot] = (path.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
            // Folded, no passage can be read off the sound, and all of its paper runs on.
            const strip = document.querySelector('.desk-sound[data-folded]');
            const from = strip?.getBoundingClientRect().left ?? Math.max(tape.left, wave.left);
            near('top of the neck', top, from - stage.left);
            near('foot of the neck', foot, sheet.left - stage.left);
            const papers = [
              colour('.desk-sound', 'background-color'),
              colour('.neck-flat', 'stop-color'),
            ];
            if (papers[0] !== papers[1]) wrong.add(`papers: ${papers.join(' and ')}`);
          };
          const after = new MessageChannel();
          let going = true;
          after.port1.onmessage = () => {
            look();
            if (going) requestAnimationFrame(() => after.port2.postMessage(0));
          };
          after.port2.postMessage(0);
          Object.assign(window, {
            seen: () => {
              going = false;
              return { frames, wrong: [...wrong].slice(0, 6) };
            },
          });
        });
      const seen = () =>
        studio.evaluate(() =>
          (window as unknown as { seen(): { frames: number; wrong: string[] } }).seen(),
        );
      await openPanel(studio, 'Presets');
      await settled(studio);
      await watch();
      if (isMobile) {
        for (const name of ['Sound', 'Settings', 'Sound', 'Layers', 'Presets'] as const) {
          await openPanel(studio, name);
          await settled(studio);
        }
      } else {
        const edge = studio.getByRole('separator', { name: 'Width of the panels' });
        for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowRight']) {
          await edge.press(key);
          await settled(studio);
        }
      }
      // A dark sheet after a light one.
      await panels
        .Presets(studio)
        .getByRole('button', { name: /^Basement/ })
        .click();
      await settled(studio);
      await studio.waitForTimeout(250);
      const { frames, wrong } = await seen();
      expect(wrong).toEqual([]);
      expect(frames).toBeGreaterThan(5);
    });
  });
}
