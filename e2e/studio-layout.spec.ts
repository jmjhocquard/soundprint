import type { Page } from '@playwright/test';
import type { Doc } from '../src/doc/types.ts';
import { expect, openDocument, saveDocument, settled, test } from './studio.ts';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Settings' });
const layouts = (page: Page) => page.getByRole('dialog', { name: 'Layouts' });
const openLayouts = async (page: Page) => {
  // One that is still closing would take the click for itself.
  await expect(layouts(page)).toBeHidden();
  await panel(page)
    .getByRole('button', { name: /^Arrange/ })
    .click();
};
const documentOf = async (page: Page): Promise<Doc> =>
  JSON.parse((await saveDocument(page)).bytes.toString());

test('shows the sheet in every layout, and takes the one that is chosen', async ({ studio }) => {
  await openLayouts(studio);
  const pictures = layouts(studio).locator('canvas');
  await expect(pictures).toHaveCount(22);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).toHaveAttribute('data-state', 'drawn', { timeout: 20_000 });
    const [frame, sheet] = await Promise.all([
      picture.locator('..').boundingBox(),
      picture.boundingBox(),
    ]);
    // The whole sheet is in its frame.
    expect(sheet?.height ?? 0).toBeLessThanOrEqual(frame?.height ?? 0);
    expect(sheet?.width ?? 0).toBeLessThanOrEqual(frame?.width ?? 0);
  }
  await layouts(studio).getByRole('radio', { name: 'Split', exact: true }).click();
  await studio.keyboard.press('Escape');
  await settled(studio);
  const doc = await documentOf(studio);
  expect(doc.layout?.id).toBe('split');
  // It came with the solid area its words stand in.
  expect(doc.objects.filter(({ role }) => role === 'panel')).toHaveLength(1);
  await studio.getByRole('button', { name: 'Undo change layout' }).click();
  await settled(studio);
  expect((await documentOf(studio)).layout?.id).toBe('masthead');
});

test('leaves everything where it is when nothing arranges it any more', async ({ studio }) => {
  await openLayouts(studio);
  const byHand = layouts(studio).getByRole('button', { name: 'By hand' });
  await byHand.click();
  // Chosen, it is in the ink of the sheet, so its words have to change with its ground.
  await expect(byHand).toHaveAttribute('aria-pressed', 'true');
  await expect(byHand).toHaveCSS('background-color', 'rgb(74, 13, 20)');
  await expect(byHand).toHaveCSS('color', 'rgb(255, 255, 255)');
  await studio.keyboard.press('Escape');
  await settled(studio);
  const doc = await documentOf(studio);
  expect(doc.layout).toBeNull();
  expect(doc.objects.some(({ auto }) => auto)).toBe(false);
  await expect(panel(studio).getByRole('button', { name: /^Arrange/ })).toContainText('By hand');
});

test('says when words run into each other, and makes room', async ({ studio }) => {
  const doc = await documentOf(studio);
  const place = { x: 200, y: 80, width: 200, height: 20, turn: 0, flipX: false, flipY: false };
  const objects = doc.objects.map((object) =>
    object.id === 'artist' ? { ...object, auto: false, place } : object,
  );
  const changed = Buffer.from(JSON.stringify({ ...doc, objects }));
  await openDocument(studio, 'over.json', changed);
  await settled(studio);
  await expect(panel(studio).getByText('Two texts overlap.')).toBeVisible();
  await panel(studio).getByRole('button', { name: 'Make room' }).click();
  await settled(studio);
  await expect(panel(studio).getByText('Two texts overlap.')).toHaveCount(0);
  await studio.getByRole('button', { name: 'Undo make room' }).click();
  await expect(panel(studio).getByText('Two texts overlap.')).toBeVisible();
});

test('starts again from an empty sheet', async ({ studio }) => {
  await studio.getByRole('button', { name: 'Ballast' }).first().click();
  await studio.getByRole('menuitem', { name: 'Empty the sheet' }).click();
  await settled(studio);
  const doc = await documentOf(studio);
  expect(doc.objects).toEqual([]);
  expect(doc.sound).not.toBeNull();
  await studio.getByRole('button', { name: 'Undo empty the sheet' }).click();
  await settled(studio);
  expect((await documentOf(studio)).objects.length).toBeGreaterThan(0);
});
