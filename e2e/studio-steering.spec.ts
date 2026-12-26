import type { Page } from '@playwright/test';
import type { ArtObject, Doc } from '../src/doc/types.ts';
import { expect, exportAs, openPart, type Rect, saveDocument, settled, test } from './studio.ts';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Settings' });
const artwork = async (page: Page): Promise<ArtObject> => {
  const { objects }: Doc = JSON.parse((await saveDocument(page)).bytes.toString());
  return objects.find(({ kind }) => kind === 'art') as ArtObject;
};
async function selectArt(page: Page): Promise<void> {
  const { x, y, width, height } = (await page.locator('.desk-sheet').boundingBox()) as Rect;
  await page.mouse.click(x + width * 0.5, y + height * 0.9);
  await expect(panel(page).getByRole('heading').first()).toHaveText(/^Strata/);
}
async function steer(page: Page, what: RegExp): Promise<void> {
  await openPart(page, 'Sound');
  await panel(page).getByRole('button', { name: 'Let the sound steer' }).click();
  await page.getByRole('menuitem', { name: what }).click();
  await settled(page);
}
const picture = async (page: Page) => {
  const { bytes } = await exportAs(page, 'SVG');
  await page.keyboard.press('Escape');
  return bytes.toString();
};

test('lets the sound steer a setting, and gives the setting back', async ({ studio, isMobile }) => {
  await selectArt(studio);
  const before = await picture(studio);
  const relief = panel(studio).getByRole('slider', { name: 'Relief', exact: true });
  await expect(relief).toBeVisible();
  await steer(studio, /^Relief/);
  await openPart(studio, 'Drawing');
  await expect(relief).toBeHidden();
  await expect(panel(studio).getByText('Relief follows loudness')).toBeVisible();
  await panel(studio).getByRole('button', { name: 'Change what relief follows' }).click();
  await expect(panel(studio).getByRole('tab', { name: 'Sound' })).toBeFocused();
  await expect(
    panel(studio).getByText(/^Relief goes from \d+% to \d+% as loudness rises\.$/),
  ).toBeVisible();
  const steered = await picture(studio);
  expect(steered).not.toBe(before);

  await panel(studio).getByRole('combobox', { name: 'Follow', exact: true }).first().click();
  await studio.getByRole('option', { name: 'Attacks', exact: true }).click();
  await settled(studio);
  await openPart(studio, 'Drawing');
  await expect(panel(studio).getByText('Relief follows attacks')).toBeVisible();
  await openPart(studio, 'Sound');
  const high = panel(studio).getByRole('textbox', { name: 'When high' });
  await high.fill('90');
  await high.press('Enter');
  await settled(studio);
  await expect(panel(studio).getByText(/to 90% as attacks rises/)).toBeVisible();
  // The playhead reads out what is heard and what is drawn there.
  // On a phone the sound is in another panel.
  if (!isMobile) {
    await studio.getByRole('slider', { name: 'Playback position' }).fill('0.5');
    const said = panel(studio).getByText(/^At the playhead: attacks \d+%, relief \d+%$/);
    await expect(said).toBeVisible();
    const middle = await said.textContent();
    await studio.getByRole('slider', { name: 'Playback position' }).fill('0.05');
    await expect(said).not.toHaveText(middle ?? '');
  }

  const { mappings } = await artwork(studio);
  expect(mappings).toHaveLength(1);
  expect(mappings[0]).toMatchObject({ from: 'attacks', to: 'relief' });
  expect(mappings[0]?.output[1]).toBeCloseTo(0.9, 6);

  await panel(studio).getByRole('button', { name: 'Start over' }).click();
  await settled(studio);
  await expect(panel(studio).getByText(/^Relief goes from .* as loudness rises\.$/)).toBeVisible();
  await studio.getByRole('button', { name: 'Undo start over with relief' }).click();
  await settled(studio);
  expect((await artwork(studio)).mappings).toEqual(mappings);

  await panel(studio).getByRole('button', { name: 'Stop steering relief' }).click();
  await openPart(studio, 'Drawing');
  await settled(studio);
  await expect(relief).toBeVisible();
  expect(await picture(studio)).toBe(before);
  await studio.getByRole('button', { name: 'Undo stop steering relief' }).click();
  await settled(studio);
  expect((await artwork(studio)).mappings).toEqual(mappings);
});

test('has finer control, and one undo takes back a held slider', async ({ studio }) => {
  await selectArt(studio);
  await steer(studio, /^Opacity/);
  const before = (await artwork(studio)).mappings;
  await panel(studio).getByText('Finer control').click();
  const gate = panel(studio).getByRole('slider', { name: 'Gate', exact: true });
  await gate.focus();
  await studio.keyboard.press('PageUp');
  await settled(studio);
  expect((await artwork(studio)).mappings[0]?.threshold).toBeCloseTo(0.1, 6);
  await studio.getByRole('button', { name: 'Undo steer opacity' }).click();
  await settled(studio);
  expect((await artwork(studio)).mappings).toEqual(before);

  await panel(studio).getByRole('combobox', { name: 'Together with' }).click();
  await studio.getByRole('option', { name: 'Highs', exact: true }).click();
  await panel(studio).getByRole('combobox', { name: 'Joined' }).click();
  await studio.getByRole('option', { name: 'First without second', exact: true }).click();
  await settled(studio);
  await expect(panel(studio).getByText(/as loudness without highs rises/)).toBeVisible();
  await panel(studio).getByRole('switch', { name: 'On', exact: true }).click();
  await settled(studio);
  await expect(panel(studio).getByText('Turned off.')).toBeVisible();
  expect((await artwork(studio)).mappings[0]).toMatchObject({
    ...{ off: true, with: { from: 'high', how: 'minus' } },
  });
});
