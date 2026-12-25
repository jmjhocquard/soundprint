import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import type { Doc } from '../src/doc/types.ts';
import { toneFile } from './sound.ts';
import { expect, openDocument, saveDocument, settled, stage, test } from './studio.ts';

const FONTS = fileURLToPath(new URL('../public/fonts/', import.meta.url));
const list = (page: Page) => page.getByRole('dialog', { name: 'Documents' });
const card = (page: Page, name: string) =>
  list(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: `Open ${name}`, exact: true }) });
const menu = (page: Page) => page.locator('.header .sound');
const documentOf = async (page: Page): Promise<Doc> =>
  JSON.parse((await saveDocument(page)).bytes.toString());

/** Draws a rectangle in the middle of the sheet. */
async function change(page: Page): Promise<void> {
  await stage(page).focus();
  await page.keyboard.press('r');
  const sheet = await page.locator('.desk-sheet').boundingBox();
  if (!sheet) throw new Error('There is no sheet.');
  await page.mouse.click(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2);
  await expect(page.locator('.mark-selected')).toHaveCount(1);
}
async function kept(page: Page): Promise<void> {
  await menu(page).click();
  await expect(page.getByText('Kept in this browser')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
}
async function openList(page: Page): Promise<void> {
  await menu(page).click();
  await page.getByRole('menuitem', { name: 'Documents', exact: true }).click();
  await expect(list(page)).toBeVisible();
}
async function choose(page: Page, name: string, what: string): Promise<void> {
  await card(page, name)
    .getByRole('button', { name: `More for ${name}` })
    .click();
  await page.getByRole('menuitem', { name: what, exact: true }).click();
}
async function reload(page: Page): Promise<void> {
  await page.reload();
  await settled(page);
}

test('has the document again after a reload', async ({ studio }) => {
  await change(studio);
  await kept(studio);
  const before = await documentOf(studio);
  await reload(studio);
  expect(await documentOf(studio)).toEqual(before);
});

test('has the last change even when the page goes at once', async ({ studio }) => {
  await change(studio);
  const count = 1 + (await documentOf(studio)).objects.length;
  await studio.keyboard.press('ControlOrMeta+d');
  await reload(studio);
  expect((await documentOf(studio)).objects).toHaveLength(count);
});

test('opens with the first sheet as long as nothing was changed', async ({ studio }) => {
  await openList(studio);
  await expect(list(studio).getByText('Nothing is kept yet.')).toBeVisible();
  await studio.keyboard.press('Escape');
  await reload(studio);
  await expect(menu(studio)).toContainText('Ballast');
});

test('keeps a sound of your own, with its audio', async ({ studio }) => {
  const picker = studio.getByLabel('Audio file');
  await picker.setInputFiles(toneFile('night_bus.wav'));
  const bar = studio.getByRole('region', { name: 'Playback and passage' });
  await expect(bar).toContainText('0:02 Mono');
  await settled(studio);
  await kept(studio);
  await reload(studio);
  await expect(bar).toContainText('0:02 Mono');
  await expect(bar.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(studio.getByText('which is not part of it')).toHaveCount(0);
  // A file made of it can be drawn wherever it is opened, but not heard.
  const file = await saveDocument(studio);
  const packed = JSON.parse(file.bytes.toString());
  expect(Object.keys(packed)).toEqual(['document', 'sounds']);
  const other = await studio.context().browser()?.newContext();
  const page = (await other?.newPage()) as Page;
  await page.goto(studio.url());
  await settled(page);
  await openDocument(page, file.name, file.bytes);
  await expect(page.getByRole('button', { name: 'Open the file to hear it' })).toBeVisible();
  await settled(page);
  expect(JSON.parse((await saveDocument(page)).bytes.toString()).document).toEqual(packed.document);
  await other?.close();
});

test('keeps a font of your own', async ({ studio, hasTouch }) => {
  test.skip(hasTouch, 'The same code as on a desktop.');
  const { x, y, width, height } = (await studio.locator('.desk-sheet').boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  await studio.mouse.click(x + width * 0.5, y + height * 0.12);
  await studio.getByRole('button', { name: 'Browse all fonts' }).click();
  const fonts = studio.getByRole('dialog', { name: 'Fonts' });
  const bytes = readFileSync(`${FONTS}fraunces/Fraunces-Italic-SOFT-WONK-opsz-wght.woff2`);
  await fonts
    .getByLabel('Font files')
    .setInputFiles({ name: 'Mine.woff2', mimeType: 'font/woff2', buffer: bytes });
  await expect(fonts.getByRole('complementary', { name: 'About Fraunces' })).toBeVisible();
  await fonts.getByRole('button', { name: 'Use this font' }).click();
  await expect(fonts).toBeHidden();
  await studio.keyboard.press('Escape');
  await settled(studio);
  await kept(studio);
  const before = await documentOf(studio);
  expect(JSON.stringify(before)).toContain('local:');
  await reload(studio);
  expect(await documentOf(studio)).toEqual(before);
  await expect(studio.getByText('is not here')).toHaveCount(0);
  await openList(studio);
  await expect(list(studio).getByText('Mine.woff2')).toBeVisible();
});

test('lists, renames, copies, deletes and brings back documents', async ({ studio }) => {
  await change(studio);
  await openList(studio);
  await expect(card(studio, 'Ballast')).toContainText('Open now');
  await expect(card(studio, 'Ballast').locator('img')).toHaveJSProperty('complete', true, {
    timeout: 20_000,
  });

  await choose(studio, 'Ballast', 'Rename');
  const name = list(studio).getByRole('textbox', { name: 'Name of the document' });
  await name.fill('Night poster');
  await name.press('Enter');
  await expect(card(studio, 'Night poster')).toBeVisible();
  await expect(menu(studio)).toContainText('Night poster');

  await choose(studio, 'Night poster', 'Duplicate');
  await expect(list(studio).getByRole('status')).toHaveText('2 documents');
  await list(studio).getByRole('button', { name: 'Open Night poster copy' }).click();
  await expect(list(studio)).toBeHidden();
  await settled(studio);
  await expect(menu(studio)).toContainText('Night poster copy');

  await openList(studio);
  await choose(studio, 'Night poster', 'Delete');
  await expect(list(studio).getByRole('status')).toHaveText('1 document');
  await expect(list(studio).getByRole('heading', { name: 'Deleted' })).toBeVisible();
  await list(studio).getByRole('button', { name: 'Put back' }).click();
  await expect(list(studio).getByRole('status')).toHaveText('2 documents');

  // The one that is open can be deleted as well. The studio goes on with a new sheet.
  await choose(studio, 'Night poster copy', 'Delete');
  await expect(menu(studio)).toContainText('Ballast');
  await list(studio).getByRole('button', { name: 'Remove all now' }).click();
  await expect(list(studio).getByRole('heading', { name: 'Deleted' })).toHaveCount(0);
  await list(studio).getByRole('button', { name: 'Open Night poster', exact: true }).click();
  await settled(studio);
  await expect(menu(studio)).toContainText('Night poster');
});

test('keeps the work of two windows apart', async ({ studio }) => {
  await change(studio);
  await kept(studio);
  const other = await studio.context().newPage();
  await other.goto(studio.url());
  await settled(other);
  await change(studio);
  await kept(studio);
  await change(other);
  await expect(other.getByText('Another window changed this document too.')).toBeVisible();
  await openList(other);
  await expect(list(other).getByRole('status')).toHaveText('2 documents');
  await other.close();
});

test('asks before it gives up what cannot be kept', async ({ studio }) => {
  await studio.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('Not here', 'SecurityError');
    };
  });
  await reload(studio);
  await expect(studio.getByRole('button', { name: 'Not kept' })).toHaveCount(0);
  await change(studio);
  await expect(studio.getByRole('alert')).toContainText('This browser keeps nothing');
  await expect(studio.getByRole('button', { name: 'Not kept' })).toBeVisible();
  const count = (await documentOf(studio)).objects.length;
  const startNew = async () => {
    await menu(studio).click();
    await studio.getByRole('menuitem', { name: 'New document' }).click();
  };
  const ask = studio.getByRole('alertdialog', { name: 'This document is not kept' });
  await startNew();
  await ask.getByRole('button', { name: 'Stay here' }).click();
  expect((await documentOf(studio)).objects).toHaveLength(count);
  await startNew();
  await ask.getByRole('button', { name: 'Go on without it' }).click();
  await expect(ask).toBeHidden();
  await settled(studio);
  expect((await documentOf(studio)).objects).toHaveLength(count - 1);
});
