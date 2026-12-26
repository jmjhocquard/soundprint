import type { Page } from '@playwright/test';
import { COLLECTIONS } from '../src/presets/library.ts';
import { documentOf } from './sound.ts';
import { expect, openPanel, openPart, settled, stage, test } from './studio.ts';

const settings = (page: Page) => page.getByRole('complementary', { name: 'Settings' });
const presets = (page: Page) => page.getByRole('list', { name: 'Presets drawn from this sound' });
const layers = (page: Page) => page.getByRole('list', { name: 'Layers, front to back' });
/** Every picture in sight is there. Closing the page would break off a request. */
const drawn = (page: Page) =>
  expect(async () => {
    const states = await presets(page)
      .locator('canvas')
      .evaluateAll((all) =>
        all.flatMap((one) => {
          const list = one.closest('.preset-panel-list')?.getBoundingClientRect();
          const { top, bottom } = one.getBoundingClientRect();
          const seen = list && bottom > list.top && top < list.bottom;
          return seen ? [one.getAttribute('data-state')] : [];
        }),
      );
    expect(states.length).toBeGreaterThan(1);
    expect(new Set(states)).toEqual(new Set(['drawn']));
  }).toPass({ timeout: 30_000 });

test('shows presets drawn from the open sound, and uses one in one step', async ({ studio }) => {
  const before = await documentOf(studio);
  await openPanel(studio, 'Presets');
  await drawn(studio);
  await studio.getByRole('combobox', { name: 'Show' }).click();
  await studio.getByRole('option', { name: 'Minimal Gallery' }).click();
  const { recipes } = COLLECTIONS.find(({ name }) => name === 'Minimal Gallery') ?? {};
  await expect(presets(studio).getByRole('listitem')).toHaveCount(recipes?.length ?? 0);
  await drawn(studio);
  await presets(studio).getByRole('button', { name: 'Black room' }).click();
  await expect(studio.getByText('Black room is on the sheet.')).toBeVisible();
  await settled(studio);
  const after = await documentOf(studio);
  expect(after.palette).not.toEqual(before.palette);
  expect(after.details).toEqual(before.details);
  await studio.getByRole('button', { name: 'Undo use preset' }).click();
  await settled(studio);
  expect(await documentOf(studio)).toEqual(before);
  await drawn(studio);
});

test('divides the settings into parts, and remembers the open one for each kind', async ({
  studio,
  isMobile,
}) => {
  const tab = (name: string) => settings(studio).getByRole('tab', { name, exact: true });
  await expect(settings(studio).getByRole('tab')).toHaveText([
    ...['Sheet', 'Words', 'Colour', 'Print', 'Motion'],
  ]);
  await openPart(studio, 'Print');
  await expect(settings(studio).getByRole('radio', { name: 'Risograph' })).toBeVisible();
  await expect(settings(studio).getByRole('combobox', { name: 'Format' })).toHaveCount(0);
  if (!isMobile) {
    await tab('Print').press('ArrowRight');
    await expect(tab('Motion')).toBeFocused();
    await expect(tab('Motion')).toHaveAttribute('aria-selected', 'true');
    await studio.keyboard.press('Home');
    await expect(tab('Sheet')).toHaveAttribute('aria-selected', 'true');
    await openPart(studio, 'Print');
    // The panel around the settings is no stop, and takes no focus from a press beside them.
    await tab('Print').press('Tab');
    await expect(settings(studio).getByRole('button', { name: 'Print finish' })).toBeFocused();
  }
  await openPanel(studio, 'Layers');
  await layers(studio)
    .getByRole('button', { name: /^Strata/ })
    .click();
  await openPanel(studio, 'Settings');
  await expect(settings(studio).getByRole('tab')).toHaveText([
    ...['Drawing', 'Sound', 'Colour', 'Place'],
  ]);
  await expect(tab('Drawing')).toHaveAttribute('aria-selected', 'true');
  await stage(studio).focus();
  await studio.keyboard.press('Escape');
  await expect(tab('Print')).toHaveAttribute('aria-selected', 'true');
});

test('keeps what the layout leaves out in a fold of its own', async ({ studio }) => {
  await openPanel(studio, 'Layers');
  const names = layers(studio).locator('.layer-name');
  const fold = layers(studio).getByRole('button', { name: /^Not in this layout/ });
  const before = await names.count();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  const left = Number(/\d+$/.exec((await fold.innerText()).trim())?.[0]);
  await fold.click();
  await expect(names).toHaveCount(before + left);
  await expect(names.last()).toHaveAccessibleDescription(/The layout has no place for it/);
  await fold.click();
  await expect(names).toHaveCount(before);
});

test('puts something new on the sheet from the dock of a phone', async ({ studio, isMobile }) => {
  test.skip(!isMobile, 'A wide window has tools for this.');
  await expect(studio.getByRole('toolbar', { name: 'Tools' })).toBeHidden();
  const count = (await documentOf(studio)).objects.length;
  await studio.getByRole('button', { name: 'Add', exact: true }).click();
  await studio.getByRole('menuitem', { name: 'Star' }).click();
  await settled(studio);
  const { objects } = await documentOf(studio);
  expect(objects).toHaveLength(count + 1);
  expect(objects.at(-1)).toMatchObject({ kind: 'shape', shape: 'star' });
  await expect(studio.locator('.mark-selected')).toHaveCount(1);
});
