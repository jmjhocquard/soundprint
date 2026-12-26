import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { ArtObject, Doc } from '../src/doc/types.ts';
import {
  apart,
  expect,
  exportAs,
  openPart,
  type Rect,
  saveDocument,
  settled,
  test,
} from './studio.ts';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Settings' });
const palettes = (page: Page) => page.getByRole('dialog', { name: 'Palettes' });
const openPalettes = async (page: Page) => {
  // One that is still closing would take the click for itself.
  await expect(palettes(page)).toBeHidden();
  await openPart(page, 'Colour');
  await panel(page)
    .getByRole('button', { name: /^Palette/ })
    .click();
};
const fromMenu = async (page: Page, name: string) => {
  await palettes(page).getByRole('button', { name: 'Save and open palettes' }).click();
  await page.getByRole('menuitem', { name }).click();
  await expect(page.getByRole('menu')).toBeHidden();
};
const documentOf = async (page: Page): Promise<Doc> =>
  JSON.parse((await saveDocument(page)).bytes.toString());

/** A picture of upright stripes, made by the browser itself. */
const stripes = (page: Page, colours: readonly string[]) =>
  page.evaluate((all) => {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 100;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    let x = 0;
    all.forEach((colour, i) => {
      const wide = i === 0 ? 150 : 150 / (all.length - 1);
      context.fillStyle = colour;
      context.fillRect(x, 0, wide, 100);
      x += wide;
    });
    return canvas.toDataURL('image/png').split(',')[1] as string;
  }, colours);

test('mixes an ink in three ways, and a slider that is held is one step', async ({ studio }) => {
  const before = (await documentOf(studio)).palette;
  await openPart(studio, 'Colour');
  await panel(studio).getByRole('button', { name: 'Mix ink 2' }).click();
  const mixer = studio.getByRole('dialog', { name: 'Ink 2' });
  const hue = mixer.getByRole('slider', { name: 'Hue' });
  await hue.focus();
  await studio.keyboard.press('Home');
  await studio.keyboard.press('Shift+ArrowRight');
  await mixer.getByRole('slider', { name: 'Strength' }).focus();
  await studio.keyboard.press('End');
  await expect(mixer.getByRole('status')).toContainText('Stronger than a screen can show');
  // The hue is not lost on the way through grey.
  await studio.keyboard.press('Home');
  await expect(hue).toHaveAttribute('aria-valuenow', '10');
  await mixer.getByRole('radio', { name: 'RGB' }).click();
  for (const [name, value] of [
    ['Red', '200'],
    ['Green', '30'],
    ['Blue', '90'],
  ] as const) {
    await mixer.getByRole('textbox', { name: `${name}, exact value` }).fill(value);
  }
  await expect(mixer.getByRole('status')).toContainText('to 1 on the paper');
  await mixer.getByRole('button', { name: 'Make this the main ink' }).click();
  await studio.keyboard.press('Escape');
  const { palette } = await documentOf(studio);
  expect(palette).toEqual({
    ...{ id: 'custom', paper: before.paper },
    inks: ['#c81e5a', before.inks[0], before.inks[2]],
  });
  await studio.getByRole('button', { name: 'Undo change main ink' }).click();
  await studio.getByRole('button', { name: 'Undo change ink' }).click();
  await settled(studio);
});

test('takes a palette from a list, a picture, a sound and a file, and keeps it', async ({
  studio,
}) => {
  await openPalettes(studio);
  // The list opens where the present palette is, however far down that is.
  const chosen = palettes(studio).getByRole('radio', { checked: true });
  await expect(chosen).toBeInViewport({ ratio: 1 });
  await expect(chosen).toBeFocused();
  await palettes(studio).getByRole('radio', { name: 'Liquid light' }).click();
  expect((await documentOf(studio)).palette).toMatchObject({
    ...{ id: 'liquid-light', paper: '#3b0f66' },
  });

  const png = await stripes(studio, ['#e8dcc0', '#123a5c', '#d2452a', '#4f9d69']);
  await palettes(studio)
    .getByLabel('Picture for a palette')
    .setInputFiles({
      name: 'shore.png',
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    });
  await expect(palettes(studio).getByRole('status')).toHaveText('Colours taken from shore.png.');
  await fromMenu(studio, 'Keep these colours');
  await expect(palettes(studio).getByRole('radio', { name: 'My palette 1' })).toBeChecked();
  await palettes(studio)
    .getByLabel('Picture for a palette')
    .setInputFiles({ name: 'none.png', mimeType: 'image/png', buffer: Buffer.from('no picture') });
  await expect(palettes(studio).getByRole('alert')).toContainText('could not be read');

  await palettes(studio).getByRole('button', { name: 'From the sound' }).click();
  await expect(palettes(studio).getByRole('alert')).toHaveCount(0);
  await palettes(studio)
    .getByLabel('Palette file')
    .setInputFiles({
      ...{ name: 'Harbour.txt', mimeType: 'text/plain' },
      buffer: Buffer.from('Use #264653, #2a9d8f and #e9c46a.'),
    });
  await expect(palettes(studio).getByRole('radio', { name: 'Harbour' })).toBeChecked();
  const pending = studio.waitForEvent('download');
  await fromMenu(studio, 'Save mine as a file');
  const file = await pending;
  const saved = JSON.parse(readFileSync(await file.path(), 'utf8'));
  expect(saved.palettes.map(({ name }: { name: string }) => name)).toEqual([
    ...['Harbour', 'My palette 1'],
  ]);
  await studio.keyboard.press('Escape');
  await settled(studio);
  expect((await documentOf(studio)).palette).toMatchObject({
    ...{ paper: '#e9c46a', inks: ['#264653', '#2a9d8f'] },
  });

  await studio.reload();
  await settled(studio);
  await openPalettes(studio);
  await palettes(studio).getByRole('radio', { name: 'Harbour' }).click();
  await palettes(studio).getByRole('button', { name: 'Remove Harbour' }).click();
  await expect(palettes(studio).getByRole('radio', { name: 'Harbour' })).toHaveCount(0);
  await expect(palettes(studio).getByRole('radio', { name: 'My palette 1' })).toBeVisible();
});

test('prints in fewer colours, with a finish, and exports what is seen', async ({ studio }) => {
  await openPart(studio, 'Colour');
  await panel(studio).getByRole('button', { name: 'One', exact: true }).click();
  await openPart(studio, 'Print');
  await panel(studio).getByRole('radio', { name: 'Risograph' }).click();
  await settled(studio);
  const doc = await documentOf(studio);
  expect(doc.objects.filter(({ kind }) => kind === 'texture')).toHaveLength(2);
  const files = [await exportAs(studio, 'PNG'), await exportAs(studio, 'SVG')];
  await studio.keyboard.press('Escape');
  const [png, svg] = await apart(studio, [
    { type: 'image/png', bytes: (files[0] as { bytes: Buffer }).bytes },
    { type: 'image/svg+xml', bytes: (files[1] as { bytes: Buffer }).bytes },
  ]);
  expect(png).toBeLessThan(0.02);
  expect(svg).toBeLessThan(0.02);
  await panel(studio).getByRole('radio', { name: 'None', exact: true }).click();
  await settled(studio);
  expect((await documentOf(studio)).objects.some(({ kind }) => kind === 'texture')).toBe(false);
});

test('starts a gradient from one that is ready', async ({ studio }) => {
  const { x, y, width, height } = (await studio.locator('.desk-sheet').boundingBox()) as Rect;
  await studio.mouse.click(x + width * 0.5, y + height * 0.9);
  await openPart(studio, 'Colour');
  await panel(studio).getByRole('radio', { name: 'Gradient', exact: true }).click();
  await panel(studio).getByRole('button', { name: 'Around the hues' }).click();
  await settled(studio);
  const art = (await documentOf(studio)).objects.find(({ kind }) => kind === 'art') as ArtObject;
  expect(art.colours.kind === 'ramp' && art.colours.stops).toHaveLength(6);
  await studio.getByRole('button', { name: /^Undo/ }).click();
  await settled(studio);
});

test('goes back to the colour there was, and to the ink it followed', async ({ studio }) => {
  const { x, y, width, height } = (await studio.locator('.desk-sheet').boundingBox()) as Rect;
  await studio.mouse.click(x + width * 0.5, y + height * 0.9);
  await openPart(studio, 'Colour');
  await panel(studio).getByRole('radio', { name: 'Gradient', exact: true }).click();
  await panel(studio).getByRole('button', { name: 'All inks' }).click();
  const coloursOf = async () => {
    await settled(studio);
    const { colours } = (await documentOf(studio)).objects.find(
      ({ kind }) => kind === 'art',
    ) as ArtObject;
    return colours.kind === 'ramp' ? colours.stops.map(({ colour }) => colour) : [];
  };
  const inks = await coloursOf();
  expect(inks.slice(0, 2)).toEqual(['ink1', 'ink2']);
  // The first is changed, then the second, which has a colour of its own to go back to.
  const back = panel(studio).getByRole('button', { name: /^Back to #/ });
  const [first, second] = [/^Colour 1 of/, /^Colour 2 of/].map((name) =>
    panel(studio).getByRole('slider', { name }),
  );
  const lighter = async () => {
    await panel(studio).getByRole('slider', { name: 'Lightness' }).focus();
    await studio.keyboard.press('Shift+ArrowRight');
  };
  await first?.focus();
  await lighter();
  await second?.focus();
  await expect(back).toHaveAttribute('aria-disabled', 'true');
  await lighter();
  const changed = await coloursOf();
  expect(changed[0]).toMatch(/^#/);
  expect(changed[1]).toMatch(/^#/);
  await back.focus();
  await studio.keyboard.press('Enter');
  // It has done what it can, and is still where the keyboard is.
  await expect(back).toHaveAttribute('aria-disabled', 'true');
  await expect(back).toBeFocused();
  expect(await coloursOf()).toEqual([changed[0], ...inks.slice(1)]);
  while (await studio.getByRole('button', { name: /^Undo/ }).isEnabled()) {
    await studio.getByRole('button', { name: /^Undo/ }).click();
  }
  await settled(studio);
});

test('mixes the ink that takes the place of a new main ink from where it stands', async ({
  studio,
}) => {
  const { inks } = (await documentOf(studio)).palette;
  await openPart(studio, 'Colour');
  await panel(studio).getByRole('button', { name: 'Mix ink 2' }).click();
  const mixer = studio.getByRole('dialog', { name: 'Ink 2' });
  await mixer.getByRole('button', { name: 'Make this the main ink' }).click();
  const back = mixer.getByRole('button', { name: `Back to ${inks[0]}, as it was` });
  await expect(back).toHaveAttribute('aria-disabled', 'true');
  await studio.keyboard.press('Escape');
  expect((await documentOf(studio)).palette.inks).toEqual([inks[1], inks[0], ...inks.slice(2)]);
});

test('says when words are hard to read, and makes them readable', async ({ studio }) => {
  const { palette } = await documentOf(studio);
  await openPart(studio, 'Colour');
  await expect(panel(studio).getByText('hard to read on this paper')).toHaveCount(0);
  await panel(studio)
    .getByRole('textbox', { name: 'Main ink, hex value' })
    .fill(palette.paper.toUpperCase());
  await studio.keyboard.press('Tab');
  await expect(panel(studio).getByText('hard to read on this paper')).toBeVisible();
  await panel(studio).getByRole('button', { name: 'Make them readable' }).click();
  await expect(panel(studio).getByText('hard to read on this paper')).toHaveCount(0);
  await settled(studio);
  const [main] = (await documentOf(studio)).palette.inks;
  expect(main?.toLowerCase()).toBe(palette.paper.toLowerCase());
});
