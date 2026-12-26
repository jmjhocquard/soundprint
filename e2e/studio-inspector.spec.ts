import type { Page } from '@playwright/test';
import type {
  ArtObject,
  Doc,
  DocObject,
  ImageObject,
  ShapeObject,
  TextObject,
} from '../src/doc/types.ts';
import { drawFrom, wavFile } from './sound.ts';
import {
  apart,
  drag,
  expect,
  exportAs,
  middle,
  openDocument,
  openPanel,
  openPart,
  type Rect,
  saveDocument,
  settled,
  stage,
  test,
} from './studio.ts';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Settings' });

const documentOf = async (page: Page): Promise<Doc> =>
  JSON.parse((await saveDocument(page)).bytes.toString());
const kept = async <T extends DocObject>(page: Page, kind: T['kind']): Promise<T> => {
  const { objects } = await documentOf(page);
  return objects.find((object) => object.kind === kind) as T;
};

/** Selects what is at a place on the sheet, given in shares of its size. */
async function select(page: Page, across: number, down: number, name: RegExp): Promise<void> {
  const { x, y, width, height } = (await page.locator('.desk-sheet').boundingBox()) as Rect;
  await page.mouse.click(x + width * across, y + height * down);
  await expect(panel(page).getByRole('heading').first()).toHaveText(name);
}
const selectArt = (page: Page) => select(page, 0.5, 0.9, /^Strata/);
const selectTitle = (page: Page) => select(page, 0.5, 0.12, /^BALLAST/);

const pick = async (page: Page, label: string | RegExp, option: string) => {
  await panel(page).getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await settled(page);
};

test('draws another artwork, sets it, and undoes each step', async ({ studio }) => {
  await selectArt(studio);
  const before = await kept<ArtObject>(studio, 'art');
  await panel(studio)
    .getByRole('combobox', { name: /^Drawing/ })
    .click();
  const samples = studio.getByRole('dialog', { name: 'Drawings' });
  // Each picture is drawn from the sound of the sheet once it is in sight.
  await expect(samples.locator('.forms-sample[data-state="drawn"]').nth(7)).toBeVisible();
  await expect(samples.locator('.forms-sample[data-state="failed"]')).toHaveCount(0);
  await samples.getByRole('combobox', { name: 'Search drawings' }).fill('wave');
  await samples.locator('.forms-item', { hasText: 'Column' }).first().click();
  await expect(samples).toBeHidden();
  await settled(studio);
  await expect(panel(studio).getByRole('heading', { name: 'Wave', exact: false })).toBeVisible();
  await panel(studio).getByRole('radio', { name: 'Pen' }).click();
  await settled(studio);
  const bar = panel(studio).getByRole('slider', { name: 'Reach' });
  await bar.focus();
  await studio.keyboard.press('Home');
  await studio.keyboard.press('ArrowRight');
  await studio.keyboard.press('ArrowRight');
  await settled(studio);
  const wave = await kept<ArtObject>(studio, 'art');
  expect([wave.family, wave.form, wave.auto]).toEqual(['wave', 'pen', true]);
  const least = Number(await bar.getAttribute('min'));
  expect(wave.params.reach).toBeCloseTo(least + 2, 6);

  await openPart(studio, 'Colour');
  await panel(studio).getByRole('radio', { name: 'Gradient', exact: true }).click();
  await panel(studio).getByRole('button', { name: 'Add a colour' }).click();
  await settled(studio);
  const { colours } = await kept<ArtObject>(studio, 'art');
  expect(colours).toMatchObject({ kind: 'ramp', steps: 8 });
  expect(colours.kind === 'ramp' && colours.stops.length).toBe(4);

  const undo = studio.getByRole('button', { name: /^Undo/ });
  while ((await undo.getAttribute('aria-disabled')) !== 'true') await undo.click();
  await settled(studio);
  expect(await kept<ArtObject>(studio, 'art')).toEqual(before);
});

test('varies the settings, but not one that is held', async ({ studio }) => {
  await selectArt(studio);
  const before = await kept<ArtObject>(studio, 'art');
  await panel(studio).getByText('Settings that stay').click();
  await panel(studio).getByRole('switch', { name: 'Relief' }).click();
  await expect(panel(studio).getByText('Settings that stay (1)')).toBeVisible();
  const vary = panel(studio).getByRole('button', { name: 'Vary the settings' });
  for (let press = 0; press < 3; press++) await vary.click();
  await settled(studio);
  const after = await kept<ArtObject>(studio, 'art');
  expect(after.held).toEqual(['relief']);
  expect(after.params.relief).toBe(before.params.relief);
  expect(after.params).not.toEqual(before.params);
  expect([after.family, after.form]).toEqual([before.family, before.form]);
  const undo = studio.getByRole('button', { name: /^Undo/ });
  for (let step = 0; step < 4; step++) await undo.click();
  await settled(studio);
  expect(await kept<ArtObject>(studio, 'art')).toEqual(before);
});

test('sets the words of a title in another font, colour and shape', async ({ studio }) => {
  test.slow();
  await selectTitle(studio);
  await panel(studio).getByRole('textbox', { name: 'Title' }).fill('Night office');
  await panel(studio).getByRole('combobox', { name: /^Font/ }).click();
  await studio.getByRole('combobox', { name: 'Search fonts' }).fill('gloo');
  await studio.getByRole('option', { name: /Gloock/ }).click();
  await settled(studio);
  let doc = await documentOf(studio);
  expect(doc.details.title).toBe('Night office');
  const title = (from: Doc) => from.objects.find(({ id }) => id === 'title') as TextObject;
  expect(title(doc)).toMatchObject({ text: '{title}', auto: true, style: { font: 'gloock' } });

  await openPart(studio, 'Colour');
  await panel(studio).getByRole('button', { name: /^Fill/ }).last().click();
  const popup = studio.getByRole('dialog', { name: 'Fill' });
  await popup.getByRole('radio', { name: 'Colour', exact: true }).click();
  await popup.getByRole('textbox', { name: 'Own colour, hex value' }).fill('#c81e5a');
  await studio.keyboard.press('Escape');
  await expect(popup).toBeHidden();
  await openPart(studio, 'Place');
  await panel(studio).getByRole('radio', { name: 'Circle' }).click();
  await settled(studio);
  doc = await documentOf(studio);
  expect(title(doc)).toMatchObject({ fill: '#c81e5a', curve: { kind: 'circle' } });
  const svg = (await exportAs(studio, 'SVG')).bytes.toString();
  expect(svg).toContain('#c81e5a');
});

test('changes a drawn shape', async ({ studio, isMobile }) => {
  const sheet = (await studio.locator('.desk-sheet').boundingBox()) as Rect;
  const [x, y] = middle(sheet);
  await stage(studio).focus();
  await studio.keyboard.press('r');
  await drag(studio, [x - 40, y - 40], [x + 40, y + 30], { touch: isMobile });
  await pick(studio, 'Kind', 'Star');
  const points = panel(studio).getByRole('textbox', { name: 'Points' });
  await points.fill('9');
  await points.press('Enter');
  await openPart(studio, 'Colour');
  await panel(studio)
    .getByRole('button', { name: /^Outline/ })
    .click();
  const popup = studio.getByRole('dialog', { name: 'Outline' });
  await popup.getByRole('radio', { name: 'Colour', exact: true }).click();
  await popup.getByRole('radio', { name: 'Ink 2' }).click();
  await studio.keyboard.press('Escape');
  await pick(studio, 'Pattern', 'Dots');
  expect(await kept<ShapeObject>(studio, 'shape')).toMatchObject({
    ...{ shape: 'star', points: 9, stroke: 'ink2', dash: [0, 2], cap: 'round' },
  });
});

/** A picture of four colours, made in the page: 300 by 200, red at the top left. */
const makePicture = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 200;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    ['#e02020', '#20a040', '#2040e0', '#f0f0f0'].forEach((colour, i) => {
      context.fillStyle = colour;
      context.fillRect((i % 2) * 150, Math.floor(i / 2) * 100, 150, 100);
    });
    return canvas.toDataURL('image/png').split(',')[1] as string;
  });

test('puts a picture on the sheet, and keeps it in the saved document', async ({ studio }) => {
  test.slow();
  const buffer = Buffer.from(await makePicture(studio), 'base64');
  await studio
    .getByLabel('Picture file')
    .setInputFiles({ name: 'four.png', mimeType: 'image/png', buffer });
  await expect(panel(studio).getByRole('button', { name: 'Choose another picture' })).toBeVisible();
  await settled(studio);
  const file = await saveDocument(studio);
  const { document: doc, pictures } = JSON.parse(file.bytes.toString());
  const image = (doc as Doc).objects.find(({ kind }) => kind === 'image') as ImageObject;
  expect(image.natural).toEqual({ width: 300, height: 200 });
  expect(Object.keys(pictures)).toEqual([image.asset]);

  const png = await exportAs(studio, 'PNG');
  await studio.keyboard.press('Escape');
  const [near] = await apart(studio, [{ type: 'image/png', bytes: png.bytes }]);
  expect(near).toBeLessThan(0.02);

  // A page that has never seen the picture gets it from the document.
  await studio.reload();
  await settled(studio);
  await openDocument(studio, file.name, file.bytes);
  await expect(studio.getByText(`Opened ${file.name}.`)).toBeVisible();
  await settled(studio);
  const [again] = await apart(studio, [{ type: 'image/png', bytes: png.bytes }]);
  expect(again).toBeLessThan(0.02);
  const { x, y, width, height } = (await studio.locator('.desk-sheet').boundingBox()) as Rect;
  await studio.mouse.click(x + width / 2, y + height / 2);
  await pick(studio, 'Print', 'Halftone dots');
  await exportAs(studio, 'SVG');
});

test('refuses what is no picture', async ({ studio }) => {
  await studio
    .getByLabel('Picture file')
    .setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('nothing') });
  await expect(studio.getByRole('alert')).toContainText('could not be read');
  expect((await documentOf(studio)).objects.some(({ kind }) => kind === 'image')).toBe(false);
});

test.describe('without a connection to the fonts', () => {
  test.use({
    // A list has to be wrapped, or it is taken for a fixture with settings.
    expected: [[/Failed request: .*gloock/i, /Failed to load resource/i], { scope: 'test' }],
  });

  test('shows a stand-in, says so, and exports nothing wrong', async ({ studio }) => {
    await studio.route(/fonts\/gloock\/.*\.woff2/, (route) => route.abort());
    await selectTitle(studio);
    await panel(studio).getByRole('combobox', { name: /^Font/ }).click();
    await studio.getByRole('combobox', { name: 'Search fonts' }).fill('gloock');
    await studio.getByRole('option', { name: /Gloock/ }).click();
    await expect(panel(studio).getByText(/could not be loaded/)).toBeVisible();
    await studio.getByRole('button', { name: 'Export' }).click();
    const dialog = studio.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('button', { name: 'Save PNG' }).click();
    await expect(dialog.getByText('The typeface Gloock could not be loaded')).toBeVisible();
    await studio.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // Once the connection is back, asking again is enough.
    await studio.unroute(/fonts\/gloock\/.*\.woff2/);
    await panel(studio).getByRole('button', { name: 'Try again' }).click();
    await expect(panel(studio).getByText(/could not be loaded/)).toBeHidden();
    await exportAs(studio, 'SVG');
  });
});

test('says so when a drawing finds nothing to draw in a sound', async ({ studio }) => {
  await openPanel(studio, 'Sound');
  const clicks = new Float32Array(8 * 11_025);
  for (const second of [1, 1.3, 2.2, 3.6, 5.5]) clicks[Math.round(second * 11_025)] = 1;
  await drawFrom(studio, wavFile('clicks.wav', [clicks], 11_025));
  await openPanel(studio, 'Settings');
  await selectArt(studio);
  const note = panel(studio).getByText('This drawing finds nothing to draw here.');
  await expect(note).toHaveCount(0);
  await panel(studio)
    .getByRole('combobox', { name: /^Drawing/ })
    .click();
  const samples = studio.getByRole('dialog', { name: 'Drawings' });
  await samples.getByRole('combobox', { name: 'Search drawings' }).fill('montage');
  await samples.locator('.forms-item', { hasText: 'Montage' }).click();
  await settled(studio);
  // Single clicks are too short to cut a figure from.
  await expect(note).toBeVisible();
});

test('takes a number as it is typed, and changes nothing without one', async ({
  studio,
  browserName,
}) => {
  await selectTitle(studio);
  await openPart(studio, 'Place');
  const undo = studio.getByRole('button', { name: 'Undo', exact: true });
  const height = panel(studio).getByRole('textbox', { name: 'Height' });
  const left = panel(studio).getByRole('textbox', { name: 'Left' });
  const was = await left.inputValue();
  const outOf = panel(studio).getByRole('button', { name: 'Take out of the layout' });

  await test.step('visiting a field rounds nothing', async () => {
    for (const field of [left, height, left]) await field.click();
    await left.press('Tab');
    await expect(outOf).toBeVisible();
    await expect(undo).toBeDisabled();
  });

  await test.step('Escape gives back the number', async () => {
    await left.click();
    await left.pressSequentially('99');
    await left.press('Escape');
    await expect(left).toHaveValue(was);
    await left.press('Tab');
    await expect(left).toHaveValue(was);
    await expect(undo).toBeDisabled();
  });

  await test.step('a comma is a point', async () => {
    await left.click();
    await left.pressSequentially('12,5');
    await left.press('Enter');
    await expect(left).toHaveValue('12.5');
    await studio.getByRole('button', { name: 'Undo move' }).click();
    if (browserName === 'chromium') {
      await studio.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await studio.evaluate(() => navigator.clipboard.writeText('17,5'));
      await left.click();
      await left.press('ControlOrMeta+v');
      await left.press('Enter');
      await expect(left).toHaveValue('17.5');
      await studio.getByRole('button', { name: 'Undo move' }).click();
    }
    await expect(left).toHaveValue(was);
  });

  await test.step('a slider takes its number back too', async () => {
    await openPart(studio, 'Colour');
    const opacity = panel(studio).getByRole('textbox', { name: 'Opacity, exact value' });
    await opacity.click();
    await opacity.press('ControlOrMeta+a');
    await opacity.pressSequentially('40');
    await expect(panel(studio).getByRole('slider', { name: 'Opacity' })).toHaveValue('40');
    await opacity.press('Escape');
    await expect(opacity).toHaveValue('100%');
    await expect(panel(studio).getByRole('slider', { name: 'Opacity' })).toHaveValue('100');
  });

  await test.step('and keeps one that an arrow or Enter has settled', async () => {
    const opacity = panel(studio).getByRole('textbox', { name: 'Opacity, exact value' });
    const slider = panel(studio).getByRole('slider', { name: 'Opacity' });
    await opacity.click();
    for (let i = 0; i < 3; i++) await opacity.press('ArrowDown');
    await opacity.press('Escape');
    await expect(opacity).toHaveValue('97%');
    await expect(slider).toHaveValue('97');
    await opacity.press('ControlOrMeta+a');
    await opacity.pressSequentially('40');
    await opacity.press('Enter');
    await opacity.press('Escape');
    await expect(slider).toHaveValue('40');
    await openPart(studio, 'Place');
    await left.click();
    await left.press('ArrowUp');
    const stepped = await left.inputValue();
    await left.pressSequentially('5');
    await left.press('Escape');
    await expect(left).toHaveValue(stepped);
  });
});

test('prints letters that a font lacks from another one', async ({ studio }) => {
  test.slow();
  await openPart(studio, 'Words');
  const field = panel(studio).getByRole('textbox', { name: 'Title', exact: true });
  const box = panel(studio).getByText('No font here has');
  await field.fill('海の夜');
  await settled(studio);
  await expect(box).toHaveCount(0);
  const { bytes } = await exportAs(studio, 'SVG');
  await studio.keyboard.press('Escape');
  // Three characters with many strokes, not three boxes with the same few lines.
  const title = /<path[^>]*(?:aria-label|id|data-name)?[^>]*d="([^"]{400,})"/.exec(
    bytes.toString(),
  );
  expect(title).not.toBeNull();
  await field.fill('A \u{13000}');
  await settled(studio);
  await expect(box).toBeVisible();
});
