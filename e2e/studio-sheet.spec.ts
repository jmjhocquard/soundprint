import type { Page } from '@playwright/test';
import {
  apart,
  drag,
  expect,
  exportAs,
  middle,
  objects,
  openPart,
  type Rect,
  saveDocument,
  settled,
  stage,
  test,
} from './studio.ts';

const pick = async (page: Page, label: string, option: string) => {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await settled(page);
};
const choose = async (page: Page, name: string) => {
  await page.getByRole('radio', { name, exact: true }).click();
  await settled(page);
};
const sheetOf = async (page: Page) => JSON.parse((await saveDocument(page)).bytes.toString());

/** The same boxes, to a fraction of a pixel. */
function expectSame(after: Record<string, Rect>, before: Record<string, Rect>) {
  expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
  for (const [id, box] of Object.entries(before)) {
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(after[id]?.[key], `${id} ${key}`).toBeCloseTo(box[key], 1);
    }
  }
}

for (const strategy of ['Lay out', 'Keep edges', 'Scale']) {
  test(`turns the sheet and back without moving anything: ${strategy}`, async ({
    studio,
    isMobile,
  }) => {
    const { title } = await objects(studio);
    const from = middle(title as Rect);
    if (isMobile) await studio.touchscreen.tap(...from);
    await drag(studio, from, [from[0] - 12, from[1] + 25], { touch: isMobile });
    const before = await objects(studio);
    await studio.getByRole('button', { name: 'Print and resizing' }).click();
    await choose(studio, strategy);
    for (let i = 0; i < 3; i++) {
      await choose(studio, 'Landscape');
      const { page } = await sheetOf(studio);
      expect(page.width).toBeGreaterThan(page.height);
      await choose(studio, 'Portrait');
    }
    expectSame(await objects(studio), before);
  });
}

test('exports a sheet of another size as it is shown', async ({ studio }) => {
  test.slow();
  await pick(studio, 'Format', 'A4');
  await choose(studio, 'Landscape');
  const svg = await exportAs(studio, 'SVG');
  expect(svg.bytes.toString().slice(0, 400)).toMatch(/width="297mm" height="210mm"/);
  const png = await exportAs(studio, 'PNG');
  // 150 dots to the inch.
  expect([png.bytes.readUInt32BE(16), png.bytes.readUInt32BE(20)]).toEqual([1754, 1240]);
  await studio.keyboard.press('Escape');
  const far = await apart(studio, [
    { type: 'image/svg+xml', bytes: svg.bytes },
    { type: 'image/png', bytes: png.bytes },
  ]);
  for (const value of far) expect(value).toBeLessThan(0.012);
});

test('takes a typed size only once it is finished', async ({ studio }) => {
  const width = studio.getByRole('textbox', { name: 'Sheet width' });
  const shape = studio.locator('.desk-sheet');
  const before = await shape.boundingBox();
  // Saving would take the focus out of the field, and that finishes it.
  await width.fill('3');
  await settled(studio);
  expect(await shape.boundingBox()).toEqual(before);
  await width.fill('300');
  await width.press('Enter');
  await expect(width).toBeFocused();
  await studio.getByRole('textbox', { name: 'Sheet height' }).fill('200');
  await stage(studio).focus();
  await settled(studio);
  expect((await sheetOf(studio)).page).toMatchObject({ width: 300, height: 200, format: 'custom' });
  await studio.getByRole('button', { name: 'Undo change size' }).click();
  await studio.getByRole('button', { name: 'Undo change size' }).click();
  expect((await sheetOf(studio)).page.format).toBe('fourfive');
});

test('changes the layout and the colours, and a held slider is one step', async ({
  studio,
  isMobile,
}) => {
  await studio.getByRole('button', { name: /^Arrange/ }).click();
  await choose(studio, 'Spine');
  await studio.keyboard.press('Escape');
  await expect(studio.getByRole('dialog', { name: 'Layouts' })).toBeHidden();
  await openPart(studio, 'Colour');
  await studio.getByRole('button', { name: /^Palette/ }).click();
  await choose(studio, 'Cobalt');
  await studio.keyboard.press('Escape');
  await openPart(studio, 'Sheet');
  const doc = await sheetOf(studio);
  expect(doc.layout.id).toBe('spine');
  expect(doc.palette).toMatchObject({ id: 'cobalt', paper: '#1f3fbf' });
  if (!isMobile) {
    const slider = studio.getByRole('slider', { name: 'Title size' });
    await slider.scrollIntoViewIfNeeded();
    const box = (await slider.locator('..').boundingBox()) as Rect;
    const track = (await studio.locator('.fader-track').first().boundingBox()) as Rect;
    // The number lies over the upper half.
    const y = box.y + box.height - 8;
    // The slider takes the focus from another control, which once cut the drag in two.
    await studio.getByRole('button', { name: /^Arrange/ }).focus();
    await drag(studio, [track.x + track.width * 0.8, y], [track.x + track.width * 0.4, y]);
    const { layout } = await sheetOf(studio);
    expect(layout.title).toBeGreaterThan(0.3);
    expect(layout.title).toBeLessThan(0.55);
    await studio.getByRole('button', { name: 'Undo size the title' }).click();
    expect((await sheetOf(studio)).layout.title).toBe(doc.layout.title);
  }
  await studio.getByRole('button', { name: 'Undo change palette' }).click();
  await studio.getByRole('button', { name: 'Undo change layout' }).click();
  expect((await sheetOf(studio)).layout.id).toBe('masthead');
});

test('holds a title to the edge that was chosen, once it is out of the layout', async ({
  studio,
}) => {
  const [x, y] = middle((await objects(studio)).title as Rect);
  await studio.mouse.click(x, y);
  await openPart(studio, 'Place');
  await studio.getByRole('button', { name: 'Take out of the layout' }).click();
  await expect(studio.getByRole('button', { name: 'Put back in the layout' })).toBeVisible();
  await studio.getByRole('button', { name: 'On another sheet' }).click();
  await pick(studio, 'Hold across', 'Right edge');
  // From the settings, too, Escape goes back to the sheet. A list that is still closing keeps it.
  await expect(studio.getByRole('listbox')).toHaveCount(0);
  await studio.keyboard.press('Escape');
  await studio.getByRole('button', { name: 'Print and resizing' }).click();
  await expect(studio.getByRole('radio', { name: 'Keep edges' })).toBeVisible();
  await choose(studio, 'Keep edges');
  const titleIn = async () => {
    const { page, objects: all } = await sheetOf(studio);
    const { place, pins } = all.find(({ id }: { id: string }) => id === 'title');
    return { width: page.width, right: page.width - place.x, pins };
  };
  const before = await titleIn();
  expect(before.pins).toEqual({ x: 'end' });
  const width = studio.getByLabel('Sheet width');
  await width.fill('700');
  await width.press('Enter');
  await settled(studio);
  const after = await titleIn();
  expect(after.width).toBe(700);
  expect(after.right).toBeCloseTo(before.right, 6);
});

test('pulls a guide out of a ruler, lines a title up with it, and shows a preview', async ({
  studio,
}) => {
  const view = (name: string) => studio.getByRole('menuitemcheckbox', { name });
  await studio.getByRole('button', { name: /^View/ }).click();
  await view('Rulers').click();
  await expect(view('Rulers')).toBeChecked();
  // Only the guide is left to line up with.
  for (const name of ['Sheet and margins', 'Grid', 'Other objects']) {
    await studio.getByRole('menuitemcheckbox', { name, exact: true }).click();
  }
  await studio.keyboard.press('Escape');
  await expect(studio.getByRole('menu')).toHaveCount(0);

  const bench = (await stage(studio).boundingBox()) as Rect;
  const sheet = (await studio.locator('.desk-sheet').boundingBox()) as Rect;
  const at = sheet.x + sheet.width * 0.1;
  await drag(studio, [bench.x + 8, bench.y + 200], [at, bench.y + 220]);
  const { guides, page } = await sheetOf(studio);
  expect(guides.across).toHaveLength(1);
  expect(guides.across[0] / page.width).toBeCloseTo(0.1, 1);

  const { title } = await objects(studio);
  const [x, y] = middle(title as Rect);
  await studio.mouse.click(x, y);
  // Two pixels short of the guide.
  const scale = sheet.width / page.width;
  const by = sheet.x + guides.across[0] * scale - (title as Rect).x + 2;
  await drag(studio, [x, y], [x + by, y + 40]);
  const place = (await sheetOf(studio)).objects.find(
    ({ id }: { id: string }) => id === 'title',
  ).place;
  expect(place.x - place.width / 2).toBeCloseTo(guides.across[0], 4);

  await stage(studio).focus();
  await studio.keyboard.press('p');
  await expect(studio.getByRole('complementary')).toHaveCount(0);
  await expect(studio.locator('.desk-overlay, .rulers')).toHaveCount(0);
  await expect(studio.getByRole('button', { name: 'Back to editing' })).toBeFocused();
  await studio.keyboard.press('Escape');
  await expect(studio.getByRole('complementary', { name: 'Settings' })).toBeVisible();
  await expect(stage(studio)).toBeFocused();

  await studio.reload();
  await settled(studio);
  await expect(studio.locator('.rulers')).toBeVisible();
});

test('drags a layer out of its group and back in, in the list', async ({ studio, isMobile }) => {
  test.skip(isMobile, 'A finger that rests on a layer opens its menu instead.');
  const list = studio.getByRole('list', { name: 'Layers, front to back' });
  const inner = list.getByRole('listitem').getByRole('list');
  const names = list.locator('.layer-name');
  await names.nth(0).click();
  await names.nth(1).click({ modifiers: ['Shift'] });
  await studio.keyboard.press('ControlOrMeta+g');
  await expect(inner.getByRole('listitem')).toHaveCount(2);
  const name = await names.nth(1).innerText();

  /** From the middle of one row to somewhere in another: 0 is its upper edge, 1 the lower one. */
  const take = async (from: number, to: number, share: number) => {
    const [a, b] = (await Promise.all(
      [from, to].map((at) => list.locator('.layer').nth(at).boundingBox()),
    )) as [Rect, Rect];
    await drag(studio, middle(a), [b.x + b.width / 2, b.y + b.height * share]);
  };
  await take(1, 0, 0.1);
  await expect(inner.getByRole('listitem')).toHaveCount(1);
  await expect(names.nth(0)).toHaveText(name);
  await take(0, 1, 0.5);
  await expect(inner.getByRole('listitem')).toHaveCount(2);
  await expect(names.nth(1)).toHaveText(name);

  // A hand so quick that nothing is drawn between the first move and the release.
  await list.evaluate((element) => {
    const [to, from] = [...element.querySelectorAll('.layer')] as [Element, Element];
    const [a, b] = [from.getBoundingClientRect(), to.getBoundingClientRect()];
    const send = (type: string, target: Element, clientX: number, clientY: number) =>
      target.dispatchEvent(
        new PointerEvent(type, {
          ...{ bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse' },
          ...{ isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 },
          ...{ clientX, clientY },
        }),
      );
    // There is no real pointer that could be held.
    element.setPointerCapture = () => {};
    const across = a.x + a.width / 2;
    send('pointerdown', from.querySelector('.layer-name') ?? from, across, a.y + a.height / 2);
    send('pointermove', element, across, a.y);
    send('pointermove', element, across, b.y + b.height * 0.1);
    send('pointerup', element, across, b.y + b.height * 0.1);
  });
  await expect(inner.getByRole('listitem')).toHaveCount(1);
  await expect(names.nth(0)).toHaveText(name);
});
