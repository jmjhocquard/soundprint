/**
 * Takes the pictures of the README from a running copy of the studio, with nothing but what a
 * person can press. The posters are saved through the Export panel, so they are what a person gets.
 * Usage: pnpm preview, then in another terminal: node scripts/screenshots.ts [gallery] [screens] [social]
 */
import { readFile, writeFile } from 'node:fs/promises';
import { chromium, type Page } from '@playwright/test';
import { WORDMARK } from '../src/studio/wordmark.ts';

const url = process.env.SITE_URL ?? 'http://localhost:4332/soundprint/';
const wanted = process.argv.slice(2);
const wants = (part: string) => wanted.length === 0 || wanted.includes(part);
const out = (name: string) => `docs/screenshots/${name}.png`;

interface Poster {
  preset: string;
  sound: 'Ballast' | 'Tidewater' | 'Glasswork';
  title: string;
  artist: string;
  note: string;
}
const poster = (
  preset: string,
  sound: Poster['sound'],
  title = '',
  artist = '',
  note = '',
): Poster => ({ preset, sound, title, artist, note });

/** Names nobody has: they are made up for these pictures. */
const POSTERS: readonly Poster[] = [
  poster('quartet', 'Glasswork', 'Low Lamps', 'The Orin Vale Quartet', 'Live at the Glass House'),
  poster('cool-side', 'Glasswork', 'Cool Side', 'Marguerite Oyelaran', 'Seven pieces for strings'),
  poster('main-stage', 'Ballast', 'Kettle Drum Parade', 'Brass & Bother', 'Saturday, main stage'),
  poster('indigo-obi', 'Glasswork', 'Paper Rain', 'Hana Brandt', 'For two pianos'),
  poster('dawn-chorus', 'Tidewater', 'First Light', 'Teodora Finch', 'Field recordings'),
  poster('last-train-home', 'Ballast', 'Last Train Home', 'Dockyard Unit', 'White label no. 3'),
  poster('dahlia', 'Tidewater', 'Hothouse', 'Ines Halloran', 'A summer in four parts'),
  poster('four-to-the-floor', 'Ballast', 'Totem', 'Company of Nine', 'All night, all floors'),
  poster('bare-plum', 'Glasswork', 'Swarm', 'Aya Lindqvist', 'Issue twelve'),
  poster('skyline', 'Ballast', 'north ferry', 'Pell & Marrow', 'Crossing at six'),
];
/** Those that stand for the studio where a link to it is shown. */
const SHOWN: readonly Poster[] = [
  poster('skyline', 'Ballast', 'north ferry', 'Pell & Marrow', 'Crossing at six'),
  poster('bare-plum', 'Ballast', 'Branches', 'Hana Brandt', 'For two pianos'),
  poster('dahlia', 'Ballast', 'Hothouse', 'Ines Halloran', 'A summer in four parts'),
];

/** The sheet is finished, and so is every sample in sight. */
async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const samples = [...document.querySelectorAll<HTMLElement>('canvas[data-state]')];
    const seen = samples.filter((one) => {
      const { top, bottom } = one.getBoundingClientRect();
      const list = one.closest('.preset-panel-list')?.getBoundingClientRect();
      return bottom > (list?.top ?? 0) && top < (list?.bottom ?? innerHeight);
    });
    return (
      document.querySelector('main')?.getAttribute('aria-busy') === 'false' &&
      document.querySelector<HTMLElement>('.desk-canvas')?.dataset.drawn === 'true' &&
      seen.every(({ dataset }) => dataset.state === 'drawn') &&
      document.getAnimations().every(({ playState }) => playState !== 'running') &&
      document.fonts.status === 'loaded'
    );
  });
  // Two frames, and the time a list takes to ask for what came into sight.
  await page.waitForTimeout(500);
}

const settings = (page: Page) => page.getByRole('complementary', { name: 'Settings' });

const side = (page: Page, name: 'Presets' | 'Layers') =>
  page.getByRole('tab', { name, exact: true }).click();
const library = async (page: Page) => {
  await side(page, 'Presets');
  await page.getByRole('button', { name: 'See all' }).click();
};

async function write(page: Page, { title, artist, note }: Omit<Poster, 'preset' | 'sound'>) {
  await settings(page).getByRole('tab', { name: 'Words' }).click();
  for (const [name, words] of [
    ['Title', title],
    ['Artist', artist],
    ['Note', note],
  ] as const) {
    const field = settings(page).getByRole('textbox', { name, exact: true });
    await field.fill(words);
    await field.press('Tab');
  }
}

async function wear(page: Page, preset: string): Promise<void> {
  await library(page);
  const card = page.locator(`[data-preset="${preset}"]`);
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await page.getByRole('dialog', { name: 'Presets' }).waitFor({ state: 'hidden' });
  await settled(page);
}

/** Closes the message beside the sheet. */
async function dismiss(page: Page): Promise<void> {
  const message = page.locator('.message').filter({ hasText: 'is on the sheet' });
  await message.getByRole('button', { name: 'Close' }).click();
  await message.waitFor({ state: 'hidden' });
}

async function savePng(page: Page, height: number): Promise<Buffer> {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Export' });
  await panel.getByRole('radio', { name: 'PNG', exact: true }).click();
  await panel.getByRole('combobox', { name: 'Size' }).click();
  await page.getByRole('option', { name: 'A size of my own' }).click();
  const field = panel.getByRole('textbox', { name: 'Height' });
  await field.fill(String(height));
  await field.press('Enter');
  const saved = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Save PNG' }).click();
  const png = await readFile(await (await saved).path());
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  return png;
}

/** The posters in two rows, each a little apart from the next. */
async function together(page: Page, pictures: readonly Buffer[]): Promise<Buffer> {
  const joined = await page.evaluate(
    async (sources) => {
      const [across, high, gap] = [5, 480, 24];
      const images = await Promise.all(
        sources.map(async (source) => {
          const image = new Image();
          image.src = `data:image/png;base64,${source}`;
          await image.decode();
          return image;
        }),
      );
      const wide = Math.max(...images.map(({ width, height }) => (width / height) * high));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(across * wide + (across + 1) * gap);
      const rows = Math.ceil(images.length / across);
      canvas.height = rows * high + (rows + 1) * gap;
      const context = canvas.getContext('2d') as CanvasRenderingContext2D;
      context.fillStyle = '#cfcfcd';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = 'high';
      images.forEach((image, i) => {
        const x = gap + (i % across) * (wide + gap);
        const y = gap + Math.floor(i / across) * (high + gap);
        context.drawImage(image, x, y, (image.width / image.height) * high, high);
      });
      return canvas.toDataURL('image/png').split(',')[1] as string;
    },
    pictures.map((png) => png.toString('base64')),
  );
  return Buffer.from(joined, 'base64');
}

const browser = await chromium.launch();
const open = async (width: number, height: number, scale = 1): Promise<Page> => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.goto(url);
  await settled(page);
  return page;
};

/** Draws posters one after another, each from its sound and with its words. */
async function print(posters: readonly Poster[], height: number): Promise<Buffer[]> {
  const pictures: Buffer[] = [];
  const page = await open(1440, 900);
  let playing = 'Ballast';
  for (const { preset, sound, ...words } of posters) {
    if (sound !== playing) {
      const bar = page.getByRole('region', { name: 'Passage', exact: true });
      await bar.getByRole('button', { name: new RegExp(playing) }).click();
      await page.getByRole('menuitem', { name: new RegExp(`^${sound}`) }).click();
      // The sheet before it stays in use until the new sound is measured.
      await bar.getByRole('button', { name: new RegExp(sound) }).waitFor();
      await settled(page);
      playing = sound;
    }
    await write(page, words);
    await wear(page, preset);
    pictures.push(await savePng(page, height));
  }
  await page.close();
  return pictures;
}

if (wants('gallery')) {
  const pictures = await print(POSTERS, 960);
  const page = await browser.newPage();
  await writeFile(out('gallery'), await together(page, pictures));
  await page.close();
}

if (wants('social')) {
  const mark = '<path d="M1 16a7.5 10.5 0 0 1 15 0z"/><path d="M16 16a7.5 10.5 0 0 0 15 0z"/>';
  const right = 'left:940px;width:340px';
  const posters = await print(SHOWN, 1280);
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
  await page.setContent(`<style>
    body { margin: 0; height: 640px; overflow: hidden; position: relative; background: #cfcfcd; }
    svg { fill: #161616; position: absolute; }
    div { position: absolute; overflow: hidden; box-shadow: 0 3px 14px rgb(0 0 0 / 28%); }
    img { display: block; height: 580px; }
  </style>
  <svg style="left:52px;top:52px;width:92px" viewBox="1 5 30 22">${mark}</svg>
  <svg style="left:52px;bottom:56px;width:330px" viewBox="0 0 ${WORDMARK.width} ${WORDMARK.height}"><path d="${WORDMARK.d}"/></svg>
  ${posters
    .map((png, i) => {
      // The first one whole, and the best part of the two others.
      const frame = [
        `left:452px;top:30px;width:464px;height:580px`,
        `${right};top:0;height:318px`,
        `${right};top:342px;height:298px`,
      ][i];
      const from = ['0,0', '0,-262px', '-124px,-54px'][i];
      const source = `data:image/png;base64,${png.toString('base64')}`;
      return `<div style="${frame}"><img alt="" style="transform:translate(${from})" src="${source}"></div>`;
    })
    .join('')}`);
  await page.waitForFunction(() => [...document.images].every(({ complete }) => complete));
  await page.screenshot({ path: 'public/social.png' });
  await page.setViewportSize({ width: 180, height: 180 });
  await page.setContent(
    `<body style="margin:0;background:#fafafa"><svg style="margin:24px" width="132" height="132" viewBox="0 0 32 32" fill="#161616">${mark}</svg>`,
  );
  await page.screenshot({ path: 'public/touch-icon.png' });
  await page.close();
}

if (wants('screens')) {
  const page = await open(1440, 900);
  await write(page, { title: 'Overnight Freight', artist: 'Dockyard Unit', note: 'Side A' });
  await wear(page, 'cool-side');
  await side(page, 'Layers');
  const layers = page.getByRole('complementary', { name: 'Layers' });
  await layers
    .getByRole('button', { name: /^Ribbon/ })
    .first()
    .click();
  await dismiss(page);
  await page.mouse.move(5, 500);
  await settled(page);
  await page.screenshot({ path: out('desktop') });

  await library(page);
  await settled(page);
  await page.screenshot({ path: out('presets') });
  await page.keyboard.press('Escape');

  await side(page, 'Layers');
  await layers
    .getByRole('button', { name: /^Overnight/i })
    .first()
    .click();
  await page.getByRole('button', { name: 'Browse all fonts' }).click();
  await settled(page);
  await page.screenshot({ path: out('fonts') });
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 820, height: 1180 });
  await settled(page);
  // Escape by key leaves a ring around the button that opened the fonts.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.screenshot({ path: out('tablet') });
  await page.close();

  const phone = await open(390, 844, 2);
  await phone.screenshot({ path: out('mobile') });
  await phone.close();
}

await browser.close();
