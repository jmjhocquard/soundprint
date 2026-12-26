import type { Page } from '@playwright/test';
import type { Doc } from '../src/doc/types.ts';
import { expect, kept, openPanel, saveDocument, settled, test } from './studio.ts';

const browser = (page: Page) => page.getByRole('dialog', { name: 'Presets' });
const card = (page: Page, name: string) =>
  browser(page).locator('.preset-own').filter({ hasText: name });
const open = async (page: Page) => {
  await openPanel(page, 'Presets');
  await page.getByRole('button', { name: 'See all' }).click();
  await expect(browser(page)).toBeVisible();
};
const choose = async (page: Page, name: string, what: string) => {
  await browser(page)
    .getByRole('button', { name: `More for ${name}`, exact: true })
    .click();
  await page.getByRole('menuitem', { name: what }).click();
};
const documentOf = async (page: Page): Promise<Doc> =>
  JSON.parse((await saveDocument(page)).bytes.toString());
/** Every small picture in sight is there. Closing the page would break off a request. */
const drawn = (page: Page, name: string) =>
  expect(card(page, name).locator('canvas')).toHaveAttribute('data-state', 'drawn', {
    timeout: 20_000,
  });

test('makes a preset of a sheet, and keeps, groups, uses and passes it on', async ({ studio }) => {
  await open(studio);
  await browser(studio).getByRole('searchbox').fill('lakeside');
  await browser(studio).locator('[data-preset="lakeside"]').click();
  await settled(studio);
  const look = await documentOf(studio);

  await open(studio);
  await browser(studio).getByRole('button', { name: 'Save this sheet' }).click();
  const field = browser(studio).getByRole('textbox', { name: 'Name of the preset' });
  await field.fill('Boat trip');
  await field.press('Enter');
  await expect(card(studio, 'Boat trip')).toHaveCount(1);
  await drawn(studio, 'Boat trip');

  await choose(studio, 'Boat trip', 'Put in a group');
  const group = browser(studio).getByRole('textbox', { name: 'Name of its group' });
  await group.fill('Summer');
  await group.press('Enter');
  await expect(
    browser(studio).getByRole('button', { name: 'Summer', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await drawn(studio, 'Boat trip');

  const file = await kept(studio, () => choose(studio, 'Boat trip', 'Save as a file'));
  expect(file.name).toBe('boat-trip.soundprint-preset.json');
  await choose(studio, 'Boat trip', 'Delete');
  await expect(browser(studio).getByText('Boat trip was deleted.')).toBeVisible();
  // The keyboard goes on in the window, not behind it.
  await expect(browser(studio).getByRole('button', { name: 'Undo', exact: true })).toBeFocused();
  await studio.keyboard.press('Enter');
  await expect(card(studio, 'Boat trip')).toHaveCount(1);
  await expect(card(studio, 'Boat trip').locator('.preset-card')).toBeFocused();

  // Another sheet after a reload.
  await browser(studio).getByRole('button', { name: 'Close' }).click();
  await studio.locator('.header .sound').click();
  await studio.getByRole('menuitem', { name: 'New document' }).click();
  await settled(studio);
  await studio.reload();
  await settled(studio);
  await open(studio);
  await browser(studio).getByRole('button', { name: 'Summer', exact: true }).click();
  await drawn(studio, 'Boat trip');
  await browser(studio)
    .getByLabel('Preset files')
    .setInputFiles({
      ...{ name: file.name, mimeType: 'application/json', buffer: file.bytes },
    });
  await expect(browser(studio).getByText('One preset added.')).toBeVisible();
  await expect(card(studio, 'Boat trip')).toHaveCount(2);
  await browser(studio)
    .getByLabel('Preset files')
    .setInputFiles({
      ...{ name: 'odd.json', mimeType: 'application/json', buffer: Buffer.from('{}') },
    });
  await expect(browser(studio).getByText('There is no preset in that file.')).toBeVisible();
  await card(studio, 'Boat trip').first().locator('.preset-card').click();
  await settled(studio);
  const after = await documentOf(studio);
  expect(after.palette).toEqual(look.palette);
  expect(after.layout).toEqual(look.layout);
});
