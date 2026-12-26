import type { Page } from '@playwright/test';
import { openingSettings } from '../src/v1/settings.ts';
import { encodeSettings } from '../tests/support/v1/settings.ts';
import { documentOf } from './sound.ts';
import { expect, HOME, openPanel, openPart, settled, test } from './studio.ts';

const opening = openingSettings(
  { title: 'Ballast', artist: 'Soundprint demo', note: '' },
  'headland',
);
/** A link as version 1 wrote it. */
const OLD = `#s=${encodeSettings({ ...opening, title: 'Été & 夜' })}`;

async function rename(page: Page, title: string): Promise<void> {
  await openPanel(page, 'Settings');
  await openPart(page, 'Words');
  const field = page.getByRole('textbox', { name: 'Title', exact: true });
  await field.fill(title);
  await field.press('Tab');
}
/** The part of the address that holds the sheet. Reads it from the page, where writing it is allowed. */
async function copyLink(page: Page): Promise<string> {
  await page.evaluate(() => {
    // Not every browser lets a test read the clipboard. Without it the link goes into the address.
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('Not allowed.')) },
    });
  });
  await page.locator('.header .sound').click();
  await page.getByRole('menuitem', { name: 'Copy a link' }).click();
  await expect(page.getByText(/^The link is in the address bar/)).toBeVisible();
  return new URL(page.url()).hash;
}

test('brings the whole sheet to somebody else', async ({ studio, browser }) => {
  await rename(studio, 'Été & 夜');
  await settled(studio);
  const mine = await documentOf(studio);
  const hash = await copyLink(studio);
  expect(hash).toMatch(/^#d=/);
  // It stays there while the document is written, as long as the sheet is the same.
  await studio.waitForTimeout(1500);
  expect(new URL(studio.url()).hash).toBe(hash);
  const other = await browser.newContext({ baseURL: new URL('./', studio.url()).href });
  const page = await other.newPage();
  await page.goto(HOME + hash);
  await settled(page);
  expect(await documentOf(page)).toEqual(mine);
  // Once it is changed, the address no longer tells what is on the sheet.
  await rename(page, 'Theirs');
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  // It is written a moment after the change.
  await page.waitForTimeout(1500);
  await page.reload();
  await settled(page);
  expect((await documentOf(page)).details.title).toBe('Theirs');
  await other.close();
});

test('goes on with the document when its own link is in the address', async ({ studio }) => {
  await rename(studio, 'Mine');
  await settled(studio);
  // It is written a moment after the change.
  await studio.waitForTimeout(1500);
  const hash = await copyLink(studio);
  await studio.reload();
  await settled(studio);
  expect(new URL(studio.url()).hash).toBe(hash);
  await rename(studio, 'Still mine');
  await expect.poll(() => new URL(studio.url()).hash).toBe('');
  await studio.waitForTimeout(1500);
  await studio.locator('.header .sound').click();
  await studio.getByRole('menuitem', { name: 'Documents' }).click();
  const list = studio.getByRole('dialog', { name: 'Documents' });
  await expect(list.locator('.document-pick')).toHaveCount(1);
});

test('opens a link of version 1', async ({ page }) => {
  await page.goto(HOME + OLD);
  await settled(page);
  const doc = await documentOf(page);
  expect(doc.details.title).toBe('Été & 夜');
  expect(doc.sound).toEqual({ id: 'ballast', name: 'Ballast' });
});

test('follows a link opened in the same tab, and keeps what was there', async ({ studio }) => {
  await rename(studio, 'Before the link');
  await settled(studio);
  const loaded = studio.waitForEvent('load');
  await studio.evaluate((hash) => {
    window.location.hash = hash;
  }, OLD);
  await loaded;
  await settled(studio);
  expect((await documentOf(studio)).details.title).toBe('Été & 夜');
  await studio.locator('.header .sound').click();
  await studio.getByRole('menuitem', { name: 'Documents' }).click();
  // It is called after its sound, and holds the title that was typed.
  const list = studio.getByRole('dialog', { name: 'Documents' });
  await list.getByRole('button', { name: 'Open Ballast', exact: true }).click();
  await settled(studio);
  expect((await documentOf(studio)).details.title).toBe('Before the link');
});

test('opens on the first sheet when a link is damaged, and says so', async ({ page }) => {
  for (const hash of ['#s=broken', '#d=broken', '#d=!']) {
    await page.goto('about:blank');
    await page.goto(HOME + hash);
    await expect(page.getByRole('alert')).toContainText('That link is damaged');
    await settled(page);
    expect((await documentOf(page)).details.title).toBe('Ballast');
  }
});
