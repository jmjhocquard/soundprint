import type { Page } from '@playwright/test';
import type { ArtObject, Doc } from '../src/doc/types.ts';
import { COLLECTIONS } from '../src/presets/library.ts';
import { PRESETS as FIRST } from '../src/v1/presets.ts';
import { expect, openPanel, openPart, saveDocument, settled, stage, test } from './studio.ts';

const every = COLLECTIONS.reduce((sum, { recipes }) => sum + recipes.length, FIRST.length);
const gallery = COLLECTIONS.find(({ name }) => name === 'Minimal Gallery')?.recipes.length ?? 0;

const browser = (page: Page) => page.getByRole('dialog', { name: 'Presets' });
const cards = (page: Page) => browser(page).locator('.preset-card');
const card = (page: Page, id: string) => browser(page).locator(`[data-preset="${id}"]`);
const search = (page: Page) => browser(page).getByRole('searchbox', { name: 'Search presets' });
const open = async (page: Page) => {
  await openPanel(page, 'Presets');
  await page.getByRole('button', { name: 'See all' }).click();
  await expect(search(page)).toBeFocused();
};
const documentOf = async (page: Page): Promise<Doc> =>
  JSON.parse((await saveDocument(page)).bytes.toString());
/** Nothing in sight is still being made. Closing the page would break off a request. */
const shown = (page: Page) =>
  expect(async () => {
    const waiting = await page.locator('.preset-sample[data-state="waiting"]').evaluateAll(
      (all) =>
        all.filter((one) => {
          const list = one.closest('.preset-list, .preset-panel-list')?.getBoundingClientRect();
          const { top, bottom } = one.getBoundingClientRect();
          return list && bottom > list.top && top < list.bottom;
        }).length,
    );
    expect(waiting).toBe(0);
  }).toPass({ timeout: 30_000 });

test('finds presets by words and by what they are made of', async ({ studio }) => {
  await open(studio);
  const count = browser(studio).locator('.browser-count');
  await expect(count).toHaveText(`${every} presets`);
  await search(studio).fill('departure');
  await expect(count).toHaveText('1 preset');
  await expect(cards(studio)).toHaveCount(1);
  await expect(card(studio, 'phosphor-room')).toBeVisible();
  await search(studio).fill('');
  await browser(studio).getByRole('button', { name: 'Minimal Gallery' }).click();
  await expect(cards(studio)).toHaveCount(gallery);
  await browser(studio).getByRole('button', { name: 'Filters' }).click();
  await browser(studio).getByRole('combobox', { name: 'Colour' }).click();
  await studio.getByRole('option', { name: 'Dark paper' }).click();
  await expect(cards(studio)).toHaveCount(2);
  await expect(browser(studio).getByRole('button', { name: 'Filters (1)' })).toBeVisible();
  for (const id of ['black-room', 'root-note']) await expect(card(studio, id)).toBeVisible();
  await search(studio).fill('no such thing');
  await expect(browser(studio).getByText('No preset fits all of this.')).toBeVisible();
  await browser(studio).getByRole('button', { name: 'Show all presets' }).click();
  await expect(cards(studio)).toHaveCount(every);
  await shown(studio);
});

test('puts a preset on the sheet in one step, and keeps the words and what was added', async ({
  studio,
}) => {
  await stage(studio).focus();
  await studio.keyboard.press('r');
  const sheet = await studio.locator('.desk-sheet').boundingBox();
  if (!sheet) throw new Error('There is no sheet.');
  await studio.mouse.click(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2);
  await settled(studio);
  const before = await documentOf(studio);
  const own = before.objects.find(({ kind, role }) => kind === 'shape' && !role);
  expect(own).toBeDefined();

  await open(studio);
  await search(studio).fill('quartet');
  await card(studio, 'quartet').click();
  await expect(browser(studio)).toBeHidden();
  await expect(studio.getByText('Quartet is on the sheet.')).toBeVisible();
  await settled(studio);
  const after = await documentOf(studio);
  const art = after.objects.find((one): one is ArtObject => one.role === 'art');
  expect(`${art?.family}/${art?.form}`).toBe('hatch/vessels');
  expect(after.layout?.id).toBe('masthead');
  expect(after.palette.id).toBe('midnight-quartet');
  expect(after.details).toEqual(before.details);
  expect(after.page).toEqual(before.page);
  expect(after.objects.find(({ id }) => id === own?.id)).toEqual(own);

  await studio.getByRole('button', { name: 'Undo use preset' }).click();
  await settled(studio);
  expect(await documentOf(studio)).toEqual(before);
});

test('offers to undo a preset only where it changed the sheet', async ({ studio }) => {
  const wear = async () => {
    await open(studio);
    await search(studio).fill('quartet');
    await card(studio, 'quartet').click();
    await expect(browser(studio)).toBeHidden();
    await settled(studio);
  };
  const message = studio.locator('.message').filter({ hasText: 'Quartet is on the sheet.' });
  const undo = message.getByRole('button', { name: 'Undo', exact: true });
  await wear();
  await expect(undo).toBeVisible();
  await openPanel(studio, 'Settings');
  await openPart(studio, 'Words');
  await studio.getByRole('textbox', { name: 'Title', exact: true }).fill('Kept');
  await settled(studio);
  await expect(undo).toBeHidden();
  await message.getByRole('button', { name: 'Close' }).click();
  // The sheet has it already, so an undo would take the title. The message is read
  // once: it goes by itself, and nothing would be left to find in it.
  await wear();
  await expect(message).toBeVisible();
  expect(await undo.count()).toBe(0);
  expect((await documentOf(studio)).details.title).toBe('Kept');
});

test('shows and uses presets in the colours and the lettering of the sheet', async ({ studio }) => {
  const before = await documentOf(studio);
  const fontOf = ({ objects }: Doc) =>
    objects.flatMap((one) => (one.kind === 'text' && one.role === 'title' ? [one.style.font] : []));
  await open(studio);
  await browser(studio).getByRole('switch', { name: 'Keep my colours' }).click();
  await browser(studio).getByRole('switch', { name: 'Keep my lettering' }).click();
  await search(studio).fill('quartet');
  await shown(studio);
  await card(studio, 'quartet').click();
  await settled(studio);
  const after = await documentOf(studio);
  expect(after.layout?.id).toBe('masthead');
  expect(after.palette).toEqual(before.palette);
  expect(fontOf(after)).toEqual(fontOf(before));
  // The choice is still there for the next one, and can be taken back.
  await open(studio);
  const colours = browser(studio).getByRole('switch', { name: 'Keep my colours' });
  await expect(colours).toBeChecked();
  await colours.click();
  await browser(studio).getByRole('switch', { name: 'Keep my lettering' }).click();
  await search(studio).fill('quartet');
  await shown(studio);
  await card(studio, 'quartet').click();
  await settled(studio);
  const plain = await documentOf(studio);
  expect(plain.palette.id).toBe('midnight-quartet');
  expect(fontOf(plain)).not.toEqual(fontOf(before));
});

test('is worked with the keyboard, and has one stop for all of its pictures', async ({
  studio,
  hasTouch,
}) => {
  test.skip(hasTouch, 'A keyboard belongs to a desktop.');
  await open(studio);
  await browser(studio).getByRole('button', { name: 'All presets' }).focus();
  await expect(browser(studio).locator('.preset-card[tabindex="0"]')).toHaveCount(1);
  await card(studio, 'tonhalle').focus();
  await studio.keyboard.press('ArrowRight');
  await expect(card(studio, 'platform-nine')).toBeFocused();
  // Straight down, into the next collection.
  await studio.keyboard.press('ArrowDown');
  await expect(card(studio, 'murmur')).toBeFocused();
  await studio.keyboard.press('ArrowUp');
  await expect(card(studio, 'platform-nine')).toBeFocused();
  await expect(card(studio, 'platform-nine')).toHaveAttribute('tabindex', '0');
  await studio.keyboard.press('ArrowLeft');
  await studio.keyboard.press('ArrowLeft');
  await expect(card(studio, 'tonhalle')).toBeFocused();
  await shown(studio);
  await studio.keyboard.press('Enter');
  await expect(browser(studio)).toBeHidden();
  await settled(studio);
  expect((await documentOf(studio)).layout?.id).toBe('modules');
});

test('fetches fonts only for the pictures in sight', async ({ studio }) => {
  // The panel beside the sheet has a few pictures of its own.
  await openPanel(studio, 'Presets');
  await shown(studio);
  const fetched = new Set<string>();
  studio.on('request', (request) => {
    const family = /\/fonts\/([\w-]+)\//.exec(request.url())?.[1];
    if (family) fetched.add(family);
  });
  await open(studio);
  await shown(studio);
  await expect(card(studio, 'tonhalle').locator('canvas')).toHaveAttribute('data-state', 'drawn');
  expect(fetched.size).toBeGreaterThan(2);
  expect(fetched).not.toContain('courier-prime');
  expect(fetched.size).toBeLessThan(30);
  await card(studio, 'reel-box').scrollIntoViewIfNeeded();
  await expect(card(studio, 'reel-box').locator('canvas')).toHaveAttribute('data-state', 'drawn', {
    timeout: 20_000,
  });
  expect(fetched).toContain('courier-prime');
  await shown(studio);
});

test('shows no picture before its title can be set', async ({ studio }) => {
  let go = () => {};
  const held = new Promise<void>((done) => {
    go = done;
  });
  await studio.route(/\/fonts\/facade\//, async (route) => {
    await held;
    await route.continue();
  });
  await open(studio);
  await search(studio).fill('shutter');
  const picture = card(studio, 'shutter').locator('canvas');
  // Everything else it needs is there long before this.
  await studio.waitForTimeout(1500);
  await expect(picture).toHaveAttribute('data-state', 'waiting');
  go();
  await expect(picture).toHaveAttribute('data-state', 'drawn');
});

test.describe('without a font', () => {
  test.use({ expected: [[/facade/, /Failed to load resource/], { scope: 'test' }] });

  test('says that a preset cannot be shown', async ({ studio }) => {
    await studio.route(/\/fonts\/facade\//, (route) => route.abort());
    await open(studio);
    await search(studio).fill('shutter');
    await expect(card(studio, 'shutter').getByText('Cannot be shown now')).toBeVisible();
  });
});
