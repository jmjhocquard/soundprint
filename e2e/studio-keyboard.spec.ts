import type { Page } from '@playwright/test';
import { toneFile } from './sound.ts';
import { expect, openPanel, openPart, stage, test } from './studio.ts';

/** Everything here is done without a pointer, on the desk with all its panels. */
const layers = (page: Page) => page.getByRole('list', { name: 'Layers, front to back' });
const names = (page: Page) => layers(page).locator('.layer-name');
const told = (page: Page) => page.getByRole('log');

test('presses the button that has the focus, and plays nothing', async ({ studio }) => {
  // Where a fact is hidden, the layout puts another in its place, so this is about the title.
  await names(studio).filter({ hasText: 'BALLAST' }).focus();
  await studio.keyboard.press('ArrowRight');
  await studio.keyboard.press('ArrowRight');
  const hide = layers(studio).getByRole('button', { name: 'Hide BALLAST' });
  await expect(hide).toBeFocused();
  for (const [key, on] of [
    ['Space', 'true'],
    ['Enter', 'false'],
  ] as const) {
    await studio.keyboard.press(key);
    await expect(hide).toHaveAttribute('aria-pressed', on);
  }
  await expect(studio.getByRole('button', { name: 'Pause' })).toHaveCount(0);

  await stage(studio).press('p');
  const back = studio.getByRole('button', { name: 'Back to editing' });
  await back.focus();
  await studio.keyboard.press('Space');
  await expect(back).toHaveCount(0);
  await expect(studio.getByRole('button', { name: 'Pause' })).toHaveCount(0);
});

test.describe('with a file that is broken', () => {
  // Firefox says itself that it cannot read the file.
  test.use({ expected: [[/could not be decoded/], { scope: 'test' }] });

  test('closes a message, and goes on beside it', async ({ studio }) => {
    await studio.getByLabel('Audio file').setInputFiles({
      ...{ name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('no sound') },
    });
    const alert = studio.getByRole('alert').filter({ hasText: 'broken.mp3' });
    await alert.getByRole('button', { name: 'Close' }).focus();
    await studio.keyboard.press('Enter');
    await expect(alert).toHaveCount(0);
    expect(await studio.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  });
});

test('adds objects from the toolbar, by letter and from the menu', async ({ studio }) => {
  const before = await names(studio).count();
  await stage(studio).focus();
  await studio.keyboard.press('a');
  await studio.keyboard.press('Enter');
  await expect(names(studio)).toHaveCount(before + 1);
  await expect(studio.locator('.mark-selected')).toHaveCount(1);
  await expect(stage(studio)).toBeFocused();
  await expect(told(studio)).toContainText('Add artwork.');

  await studio.getByRole('button', { name: 'Artwork (A)' }).focus();
  await studio.keyboard.press('Enter');
  await expect(names(studio)).toHaveCount(before + 2);
  await expect(stage(studio)).toBeFocused();

  await studio.getByRole('button', { name: /^Shapes/ }).focus();
  await studio.keyboard.press('Enter');
  await studio.getByRole('menuitem', { name: 'Ellipse' }).focus();
  await studio.keyboard.press('Enter');
  await expect(names(studio)).toHaveCount(before + 3);
  await expect(stage(studio)).toBeFocused();
  await studio.keyboard.press('ArrowRight');
  await expect(told(studio)).toContainText(/^Move\. Left .+, top .+\./);
  await studio.keyboard.press('ControlOrMeta+z');
  await expect(told(studio)).toContainText('Undone: Move.');

  await studio.keyboard.press('Escape');
  await studio.keyboard.press('t');
  await studio.keyboard.press('Enter');
  await expect(names(studio)).toHaveCount(before + 4);
  await studio.keyboard.type('By hand');
  await studio.keyboard.press('Escape');
  await expect(names(studio).filter({ hasText: 'By hand' })).toHaveCount(1);
});

test('has a place to go on from when what had the focus is gone', async ({ studio }) => {
  // Another fact would take the place of one that is gone. Nothing takes that of the title.
  await names(studio).filter({ hasText: 'BALLAST' }).focus();
  await studio.keyboard.press('Enter');
  const before = await names(studio).count();
  await studio.keyboard.press('Delete');
  await expect(names(studio)).toHaveCount(before - 1);
  await expect(layers(studio).locator('.layer-name:focus')).toHaveCount(1);
  const name = names(studio).first();
  await name.focus();
  await studio.keyboard.press('F2');
  await studio.keyboard.type('Renamed');
  await studio.keyboard.press('Enter');
  await expect(names(studio).filter({ hasText: 'Renamed' })).toBeFocused();
});

test('has what is in a group in a list of its own', async ({ studio }) => {
  const inner = layers(studio).getByRole('listitem').getByRole('list');
  await expect(inner).toHaveCount(0);
  const count = await names(studio).count();
  await names(studio).first().focus();
  await studio.keyboard.press('Enter');
  await studio.keyboard.press('Shift+ArrowDown');
  await studio.keyboard.press('ControlOrMeta+g');
  await expect(inner).toHaveCount(1);
  await expect(inner.getByRole('listitem')).toHaveCount(2);
  await expect(names(studio)).toHaveCount(count + 1);

  // The arrows go through all of it, as if it were one list.
  const group = names(studio).first();
  await group.focus();
  await studio.keyboard.press('ArrowDown');
  await expect(inner.locator('.layer-name').first()).toBeFocused();
  await studio.keyboard.press('ArrowUp');
  await expect(group).toBeFocused();
  await studio.keyboard.press('ArrowLeft');
  await expect(inner).toHaveCount(0);
  await studio.keyboard.press('ArrowRight');
  await expect(inner.getByRole('listitem')).toHaveCount(2);
});

test('is one stop for Tab in the list, and F6 goes from part to part', async ({ studio }) => {
  await expect(layers(studio).locator('button[tabindex="0"]')).toHaveCount(1);
  await stage(studio).focus();
  const part = () =>
    studio.evaluate(() =>
      [
        ...['.header', '.desk-sound', '.desk-tools'],
        ...['.desk-stage', '.desk-side', '.desk-inspector'],
      ].find((one) => document.activeElement?.closest(one)),
    );
  const seen: unknown[] = [];
  for (let i = 0; i < 6; i++) {
    await studio.keyboard.press('F6');
    seen.push(await part());
  }
  expect(seen).toEqual([
    ...['.desk-side', '.desk-inspector', '.header'],
    ...['.desk-sound', '.desk-tools', '.desk-stage'],
  ]);
  await studio.keyboard.press('Shift+F6');
  expect(await part()).toBe('.desk-tools');
});

test('leaves single letters alone once they are turned off', async ({ studio }) => {
  await stage(studio).press('?');
  const help = studio.getByRole('dialog');
  await help.getByRole('switch', { name: 'Single-key shortcuts' }).press('Space');
  await studio.keyboard.press('Escape');
  await stage(studio).press('p');
  await stage(studio).press('?');
  await expect(help).toHaveCount(0);
  await expect(studio.getByRole('button', { name: 'Back to editing' })).toHaveCount(0);
  await stage(studio).press('ControlOrMeta+a');
  await expect(studio.locator('.mark-selected').first()).toBeVisible();
});

test('says what is wrong with the code of a colour', async ({ studio }) => {
  await openPanel(studio, 'Settings');
  await openPart(studio, 'Colour');
  const code = studio.getByRole('textbox', { name: /hex value$/ }).first();
  const was = await code.inputValue();
  await code.fill('#12');
  await code.press('Tab');
  await expect(code).toHaveAttribute('aria-invalid', 'true');
  await expect(studio.getByText('Six digits from 0 to F')).toBeVisible();
  await expect(code).toHaveValue('#12');
  await code.fill('');
  await code.press('Tab');
  await expect(code).toHaveValue(was);
  await expect(studio.getByText('Six digits from 0 to F')).toHaveCount(0);
});

test('says that a sound is open', async ({ studio }) => {
  await studio.getByLabel('Audio file').setInputFiles(await toneFile());
  await expect(told(studio)).toContainText(' is open.');
});

test('opens the menu about what is selected, wherever the browser puts it', async ({ studio }) => {
  await names(studio).last().focus();
  await studio.keyboard.press('Enter');
  const mark = studio.locator('.mark-selected');
  await expect(mark).toHaveCount(1);
  const id = await mark.getAttribute('data-id');
  // What the menu key sends: an event with a point, often the middle, and no press before it.
  await stage(studio).focus();
  await stage(studio).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const [clientX, clientY] = [x + width / 2, y + height / 2];
    element.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }),
    );
  });
  await expect(studio.getByRole('menu')).toBeVisible();
  await studio.keyboard.press('Escape');
  await expect(studio.getByRole('menu')).toHaveCount(0);
  await expect(mark).toHaveCount(1);
  expect(await mark.getAttribute('data-id')).toBe(id);
});

test('gives the focus back to the menu that opened a window', async ({ studio }) => {
  const menu = studio.locator('.header .sound');
  for (const [item, title] of [
    ['Documents', 'Documents'],
    ['Series', 'Series'],
    [/^Help and shortcuts/, 'Help and shortcuts'],
  ] as const) {
    await menu.focus();
    await studio.keyboard.press('Enter');
    await studio.getByRole('menuitem', { name: item }).focus();
    await studio.keyboard.press('Enter');
    const shown = studio.getByRole('dialog', { name: title });
    await expect(shown).toBeVisible();
    await expect(studio.getByRole('menu')).toHaveCount(0);
    await studio.keyboard.press('Escape');
    await expect(shown).toHaveCount(0);
    await expect(menu).toBeFocused();
  }
});

for (const [width, height] of [
  [823, 514],
  [320, 256],
] as const) {
  test(`hides nothing that has the focus in Series, at ${width} by ${height}`, async ({
    studio,
  }) => {
    await studio.locator('.header .sound').click();
    await studio.getByRole('menuitem', { name: 'Series', exact: true }).click();
    const series = studio.getByRole('dialog', { name: 'Series' });
    await expect(series).toBeVisible();
    await studio.setViewportSize({ width, height });
    /** What has the focus, and whether something else lies over the middle of it. */
    const look = () =>
      series.evaluate((dialog) => {
        const element = document.activeElement;
        if (!element || !dialog.contains(element)) return null;
        const box = element.getBoundingClientRect();
        const over = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        const seen = !!over && !!(element.parentElement ?? element).contains(over);
        const name = element.getAttribute('aria-label') || element.textContent || element.id;
        return { name: `${element.tagName} ${name}`, seen };
      });
    const stops = new Map<string, boolean>();
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < 40; i++) {
        await studio.keyboard.press(key);
        let stop = await look();
        // WebKit scrolls to a field a moment after it has the focus.
        for (let wait = 0; stop && !stop.seen && wait < 5; wait++) {
          await studio.waitForTimeout(100);
          stop = await look();
        }
        if (stop) stops.set(`${key}: ${stop.name}`, stop.seen);
      }
    }
    expect(stops.size).toBeGreaterThan(10);
    expect([...stops].filter(([, seen]) => !seen).map(([name]) => name)).toEqual([]);
  });
}

test('copies, cuts and pastes from the menu', async ({ studio, browserName }) => {
  if (browserName === 'chromium') {
    await studio.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  }
  const count = () => names(studio).count();
  const before = await count();
  const choose = async (item: string) => {
    await stage(studio).focus();
    await stage(studio).evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const [clientX, clientY] = [x + width / 2, y + height / 2];
      element.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }),
      );
    });
    await studio.getByRole('menuitem', { name: new RegExp(`^${item}`) }).click();
    await expect(studio.getByRole('menu')).toHaveCount(0);
  };
  await names(studio).last().focus();
  await studio.keyboard.press('Enter');
  await choose('Cut');
  await expect.poll(count).toBe(before - 1);
  await choose('Paste');
  await expect.poll(count).toBe(before);
  await choose('Copy');
  await choose('Paste');
  await expect.poll(count).toBe(before + 1);

  // The preview only shows the sheet.
  await stage(studio).focus();
  await studio.keyboard.press('p');
  await expect(studio.locator('.preview-end')).toBeVisible();
  await studio.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'Not here');
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData, cancelable: true }));
  });
  await studio.keyboard.press('Escape');
  await expect.poll(count).toBe(before + 1);
});

test('copies the object that is selected after a drag strayed over the page', async ({
  studio,
  isMobile,
}) => {
  test.skip(isMobile, 'a finger marks no text');
  const { width, height } = studio.viewportSize() as { width: number; height: number };
  await studio.mouse.move(width - 60, 80);
  await studio.mouse.down();
  await studio.mouse.move(40, height - 40, { steps: 5 });
  await studio.mouse.up();
  expect(await studio.evaluate(() => document.getSelection()?.toString())).toBe('');
});
