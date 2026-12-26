import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import type { Doc, TextObject } from '../src/doc/types.ts';
import {
  asSomebodyElse,
  drag,
  expect,
  exportAs,
  LEFT_EARLY,
  openDocument,
  type Rect,
  saveDocument,
  settled,
  stage,
  test,
} from './studio.ts';

const FONTS = fileURLToPath(new URL('../public/fonts/', import.meta.url));
const panel = (page: Page) => page.getByRole('complementary', { name: 'Settings' });
const browser = (page: Page) => page.getByRole('dialog', { name: 'Fonts' });
const list = (page: Page) => browser(page).getByRole('listbox', { name: 'Fonts' });
const chosen = (page: Page) => list(page).getByRole('option', { selected: true });
const samples = (page: Page) => browser(page).locator('.browser-sample');

const documentOf = async (page: Page): Promise<Doc> =>
  JSON.parse((await saveDocument(page)).bytes.toString());
const texts = async (page: Page) =>
  (await documentOf(page)).objects.filter((one): one is TextObject => one.kind === 'text');
const fontsOf = async (page: Page) =>
  Object.fromEntries((await texts(page)).map(({ id, style }) => [id, style.font]));

/** Opens the browser for the title. */
async function open(page: Page): Promise<void> {
  const { x, y, width, height } = (await page.locator('.desk-sheet').boundingBox()) as Rect;
  await page.mouse.click(x + width * 0.5, y + height * 0.12);
  await expect(panel(page).getByRole('heading').first()).toHaveText(/^BALLAST/);
  await panel(page).getByRole('button', { name: 'Browse all fonts' }).click();
  await expect(browser(page)).toBeVisible();
}

/** All there is about the chosen font. A phone shows the list first. */
async function openAbout(page: Page): Promise<void> {
  const more = browser(page).getByRole('button', { name: 'More about this font' });
  await expect(browser(page).getByRole('button', { name: 'Use this font' })).toBeVisible();
  if ((await more.count()) > 0 && (await more.getAttribute('aria-expanded')) === 'false') {
    await more.click();
  }
}

/** Every sample in sight is there. Without this, closing the page would break off a request. */
async function shown(page: Page): Promise<void> {
  await expect(page.locator('.browser-sample[data-state="loading"]')).toHaveCount(0);
}

/** How much of the row at the top of the list is out of sight, in pixels. */
const cut = (page: Page) =>
  list(page).evaluate((element) => {
    const { top } = element.getBoundingClientRect();
    const rows = [...element.querySelectorAll('[role=option]')].map((row) =>
      row.getBoundingClientRect(),
    );
    const first = rows.find((row) => row.top < top - 1 && row.bottom > top + 1);
    return first ? Math.round(top - first.top) : 0;
  });

test('finds a font, keeps it, and sets a text in the cut that was tried', async ({ studio }) => {
  await open(studio);
  await expect(chosen(studio)).toHaveAccessibleName(/^Big Shoulders, by /);
  const search = browser(studio).getByRole('searchbox', { name: 'Search fonts' });
  await expect(search).toBeFocused();
  await search.fill('velvetyne murmure');
  await expect(browser(studio).getByRole('status')).toHaveText('1 font');
  await search.fill('fraunces');
  await list(studio).getByRole('option', { name: 'Fraunces' }).click();
  const about = browser(studio).getByRole('complementary', { name: 'About Fraunces' });
  await about.getByRole('button', { name: 'Add to favourites' }).click();
  await openAbout(studio);
  await about.getByRole('combobox', { name: 'Style' }).click();
  await studio.getByRole('option', { name: 'Black', exact: true }).click();
  const axis = about.getByRole('slider', { name: 'Softness' });
  await axis.focus();
  await studio.keyboard.press('End');
  await expect(about.getByRole('link', { name: 'SIL Open Font License 1.1' })).toHaveAttribute(
    'href',
    /fonts\/fraunces\/LICENSE\.txt$/,
  );
  await shown(studio);
  await about.getByRole('button', { name: 'Use this font' }).click();
  await expect(browser(studio)).toBeHidden();
  await settled(studio);
  const title = (await texts(studio)).find(({ role }) => role === 'title');
  expect(title?.style).toMatchObject({ font: 'fraunces', axes: { wght: 900, SOFT: 100 } });
  await studio.keyboard.press('ControlOrMeta+z');
  await settled(studio);
  expect((await fontsOf(studio)).title).toBe('big-shoulders');

  // Favourites and the last ones used belong to the person, so they outlast the page.
  await studio.reload();
  await settled(studio);
  await open(studio);
  for (const shelf of ['Favourites', 'Used last']) {
    await browser(studio).getByRole('button', { name: shelf, exact: true }).click();
    await expect(list(studio).getByRole('option')).toHaveCount(1);
    await expect(list(studio).getByRole('option')).toHaveAccessibleName(/^Fraunces, by /);
  }
  await browser(studio).getByRole('button', { name: 'From my files' }).click();
  await expect(browser(studio).getByText('Nothing here yet.')).toBeVisible();
  await browser(studio).getByRole('button', { name: 'Show all fonts' }).click();
  await expect(browser(studio).getByRole('status')).toHaveText('306 fonts');
  await shown(studio);
});

test('looks through hundreds of fonts without fetching them', async ({ studio }) => {
  const asked = new Set<string>();
  studio.on('request', (request) => {
    if (/\/fonts\/.*\.(woff2?|ttf|otf)$/.test(request.url())) asked.add(request.url());
  });
  await open(studio);
  await shown(studio);
  await list(studio).focus();
  await studio.keyboard.press('Home');
  await expect(chosen(studio)).toHaveAccessibleName(/^Abril Fatface, by /);
  asked.clear();
  // As fast as a held key repeats, whatever the machine is busy with: no timer can run in between.
  await list(studio).evaluate(async (element) => {
    for (let i = 0; i < 25; i++) {
      const press = { key: 'ArrowDown', bubbles: true, cancelable: true };
      element.dispatchEvent(new KeyboardEvent('keydown', press));
      await Promise.resolve();
    }
  });
  await expect(chosen(studio)).toHaveAttribute('aria-posinset', '26');
  await expect(chosen(studio)).toBeInViewport();
  expect(await cut(studio)).toBe(0);
  await shown(studio);
  // Only the font that the keyboard rests on.
  expect(asked.size).toBeLessThan(5);
  await studio.keyboard.press('End');
  await expect(chosen(studio)).toHaveAttribute('aria-posinset', '306');
  await expect(chosen(studio)).toBeInViewport();
  // Few of the rows exist at once.
  expect(await list(studio).getByRole('option').count()).toBeLessThan(40);
  await shown(studio);
});

test('never rests on a row that is cut through its name', async ({ studio, isMobile }) => {
  await open(studio);
  await shown(studio);
  await list(studio).focus();
  await studio.keyboard.press('Home');
  const top = () => list(studio).evaluate((element) => element.scrollTop);
  /** Where it has come to rest: the same place, three looks in a row. */
  const rest = async () => {
    const seen: number[] = [];
    await expect
      .poll(async () => {
        seen.push(await top());
        return new Set(seen.slice(-3)).size === 1 && seen.length > 2;
      })
      .toBe(true);
  };
  const { x, y, width, height } = (await list(studio).boundingBox()) as Rect;
  const [cx, cy] = [x + width / 2, y + height / 2] as const;
  if (isMobile) await drag(studio, [cx, cy + 40], [cx, cy - 57], { touch: true, steps: 12 });
  else {
    await studio.mouse.move(cx, cy);
    await studio.mouse.wheel(0, 137);
  }
  await expect.poll(top).toBeGreaterThan(20);
  await rest();
  await expect.poll(() => cut(studio)).toBe(0);
  for (const key of ['PageDown', 'PageDown', 'End', 'PageUp']) {
    await studio.keyboard.press(key);
    await rest();
    expect(await cut(studio), key).toBe(0);
    await expect(chosen(studio)).toBeInViewport({ ratio: 0.99 });
  }
  // The smallest step moves it on, not back to where it was.
  if (!isMobile) {
    const before = await top();
    await studio.mouse.wheel(0, -30);
    await expect.poll(top).toBeLessThan(before - 40);
    await rest();
    expect(await cut(studio)).toBe(0);
    await studio.mouse.wheel(0, 30);
    await expect.poll(top).toBe(before);
  }
  // As far down as it goes, with a pointer too.
  await list(studio).evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  await rest();
  expect(await cut(studio)).toBe(0);
  await shown(studio);
});

test('shows a person their own words in each font', async ({ studio }) => {
  await open(studio);
  await browser(studio).getByLabel('Your own words').fill('Night Bus 27');
  await browser(studio).getByRole('button', { name: 'Club night' }).click();
  await expect(list(studio).getByRole('option').first()).toHaveAccessibleName(/^Orbitron, by /);
  await shown(studio);
  await expect(browser(studio).locator('[data-state="failed"]')).toHaveCount(0);
  const rows = list(studio).locator('.browser-sample');
  await expect(rows.first()).toHaveText('Night Bus 27');
  const families = await rows.evaluateAll((all) =>
    all.map((one) => getComputedStyle(one).fontFamily),
  );
  expect(new Set(families).size).toBe(families.length);
  // Nothing reaches the sheet from here, and nothing on the sheet is deleted by typing.
  const words = browser(studio).getByLabel('Your own words');
  await words.press('Backspace');
  await words.press('Space');
  await words.press('ControlOrMeta+z');
  await words.press('Delete');
  await shown(studio);
  await studio.keyboard.press('Escape');
  await expect(browser(studio)).toBeHidden();
  // The text is still the one that is selected.
  await expect(panel(studio).getByRole('heading').first()).toHaveText(/^BALLAST/);
  const title = (await texts(studio)).find(({ role }) => role === 'title');
  expect(title?.style.font).toBe('big-shoulders');
  await expect(studio.getByRole('button', { name: 'Undo', exact: false }).first()).toBeDisabled();
});

test('sets the whole sheet in a pair, as one step', async ({ studio }) => {
  const before = await fontsOf(studio);
  await open(studio);
  await browser(studio).getByRole('searchbox', { name: 'Search fonts' }).fill('gloock');
  await list(studio).getByRole('option', { name: 'Gloock' }).click();
  await shown(studio);
  await openAbout(studio);
  await browser(studio).getByRole('button', { name: 'Set the sheet in both' }).click();
  await expect(browser(studio)).toBeHidden();
  await settled(studio);
  const { title, ...others } = await fontsOf(studio);
  expect(title).toBe('gloock');
  expect(new Set(Object.values(others))).toEqual(new Set(['instrument-sans']));
  await studio.keyboard.press('ControlOrMeta+z');
  await settled(studio);
  expect(await fontsOf(studio)).toEqual(before);
});

test.describe('in the browser of somebody else', () => {
  test.use({ expected: [[LEFT_EARLY], { scope: 'test' }] });

  test('sets a text in a font from a file, and says when that file is missing', async ({
    studio,
  }) => {
    await open(studio);
    const files = browser(studio).getByLabel('Font files');
    await files.setInputFiles({
      ...{ name: 'letter.ttf', mimeType: 'font/ttf', buffer: Buffer.from('Dear reader, no font.') },
    });
    await expect(browser(studio).getByRole('alert')).toContainText('letter.ttf: This is not a TTF');
    await files.setInputFiles({
      ...{ name: 'mine.woff2', mimeType: 'font/woff2' },
      buffer: readFileSync(`${FONTS}pilowlava/Pilowlava-Regular.woff2`),
    });
    await expect(browser(studio).getByRole('alert')).toHaveCount(0);
    await expect(chosen(studio)).toHaveAccessibleName(/^Pilowlava/);
    await expect(samples(studio).first()).toHaveAttribute('data-state', 'ready');
    await shown(studio);
    await browser(studio).getByRole('button', { name: 'Use this font' }).click();
    await settled(studio);
    expect((await fontsOf(studio)).title).toBe('local:Pilowlava');
    const svg = await exportAs(studio, 'SVG');
    expect(svg.bytes.length).toBeGreaterThan(1000);
    await studio.keyboard.press('Escape');

    // Another person has the document but not the file.
    const { bytes } = await saveDocument(studio);
    await asSomebodyElse(studio);
    await openDocument(studio, 'sheet.json', bytes);
    await settled(studio);
    const { x, y, width, height } = (await studio.locator('.desk-sheet').boundingBox()) as Rect;
    await studio.mouse.click(x + width * 0.5, y + height * 0.12);
    await expect(panel(studio).getByText('This font came from a file.')).toBeVisible();
    await studio.getByRole('button', { name: 'Export' }).click();
    const exporting = studio.getByRole('dialog', { name: 'Export' });
    await exporting.locator('.export-save').click();
    await expect(exporting.getByText('The font Pilowlava is not here.')).toBeVisible();
    await studio.keyboard.press('Escape');
    await stage(studio).focus();
  });
});

test('says which fonts lack the letters of somebody’s words', async ({ studio }) => {
  await open(studio);
  await browser(studio).getByRole('searchbox', { name: 'Search fonts' }).fill('anton');
  await browser(studio).getByLabel('Your own words').fill('ليلة');
  await expect(samples(studio).first()).toHaveText(/^Lacks these letters\./);
  await browser(studio).getByLabel('Your own words').fill('Night');
  await expect(samples(studio).first()).toHaveText('Night');
  await shown(studio);
});

test.describe('without a connection', () => {
  test.use({ expected: [/Failed request|Failed to load|ERR_|NetworkError|downloadable font/] });

  test('fetches a font for its sample again once there is one', async ({ studio }) => {
    await open(studio);
    await browser(studio).getByRole('searchbox', { name: 'Search fonts' }).fill('fraunces');
    await studio.route(/fraunces/, (route) => route.abort());
    const words = browser(studio).getByLabel('Your own words');
    await words.fill('Night');
    await expect(samples(studio).first()).toHaveText('This font could not be loaded.');
    await studio.unroute(/fraunces/);
    await studio.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(samples(studio).first()).toHaveText('Night');
    await expect(samples(studio).first()).toHaveAttribute('data-state', 'ready');
  });
});
