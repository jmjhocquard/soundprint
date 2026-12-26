import type { Page } from '@playwright/test';
import type { Doc } from '../src/doc/types.ts';
import { isPlainJpeg, withoutProfile } from '../src/output/jpeg.ts';
import {
  apart,
  documentIn,
  expect,
  exportAs,
  kept,
  type Saved,
  saveDocument,
  settled,
  test,
} from './studio.ts';

const panel = (page: Page) => page.getByRole('dialog', { name: 'Export' });
const facts = (page: Page) => panel(page).locator('.export-facts');
const status = (page: Page) => panel(page).getByRole('status');

async function openExport(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(panel(page)).toBeVisible();
}
async function choose(page: Page, label: string, option: string | RegExp): Promise<void> {
  await panel(page).getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
  await expect(page.getByRole('listbox')).toBeHidden();
}
async function type(page: Page, label: string, text: string): Promise<void> {
  const field = panel(page).getByRole('textbox', { name: label });
  await field.fill(text);
  await field.press('Enter');
}
const save = (page: Page, kind: string): Promise<Saved> =>
  kept(page, () =>
    panel(page)
      .getByRole('button', { name: `Save ${kind}` })
      .click(),
  );

/** Width and height, as the file itself says. */
function sizeOf({ bytes }: Saved): [number, number] {
  if (bytes.toString('latin1', 1, 4) === 'PNG')
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  for (let at = 2; at < bytes.length; at += 2 + bytes.readUInt16BE(at + 2)) {
    const marker = bytes.readUInt8(at + 1);
    if (marker >= 0xc0 && marker <= 0xc2) {
      return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
    }
  }
  throw new Error('Neither a PNG nor a JPEG.');
}

test('makes what a photo lab, a post and a print shop ask for', async ({ studio }) => {
  test.slow();
  const { page } = documentIn(await saveDocument(studio)) as Doc;
  const inches = (length: number) => Math.round((length / 25.4) * 300);
  await openExport(studio);

  await choose(studio, 'Made for', 'A photo lab');
  await expect(panel(studio).getByRole('radio', { name: 'JPEG' })).toBeChecked();
  await expect(facts(studio)).toContainText('at 300 dpi');
  const photo = await save(studio, 'JPEG');
  expect(photo.name).toBe('ballast.jpg');
  const [width, height] = sizeOf(photo);
  expect(Math.abs(width - inches(page.width))).toBeLessThanOrEqual(1);
  expect(Math.abs(height - inches(page.height))).toBeLessThanOrEqual(1);
  // 300 pixels to the inch, both ways, and nothing in it that another program could misread. Some
  // browsers add the profile of sRGB, which a photo lab can use.
  expect([...photo.bytes.subarray(13, 18)]).toEqual([1, 1, 44, 1, 44]);
  expect(isPlainJpeg(withoutProfile(photo.bytes), width, height)).toBe(true);
  await expect(status(studio)).toContainText('Saved ballast.jpg');

  await choose(studio, 'Made for', 'Posts and messages');
  const post = await save(studio, 'PNG');
  expect(Math.max(...sizeOf(post))).toBe(2160);

  await studio.keyboard.press('Escape');
  await expect(panel(studio)).toBeHidden();
  const [lossy, exact] = await apart(studio, [
    { type: 'image/jpeg', bytes: photo.bytes },
    { type: 'image/png', bytes: post.bytes },
  ]);
  expect(lossy).toBeLessThan(0.03);
  expect(exact).toBeLessThan(0.02);

  await openExport(studio);
  await choose(studio, 'Made for', 'A print shop');
  await expect(panel(studio).getByRole('radio', { name: 'PDF' })).toBeChecked();
  await expect(facts(studio)).toContainText('the letters too');
  const sheet = await save(studio, 'PDF');
  expect(sheet.bytes.toString('latin1', 0, 5)).toBe('%PDF-');

  // Changing anything it asks for makes it a choice of one's own.
  await panel(studio).getByRole('switch', { name: 'Leave out the paper' }).click();
  await expect(panel(studio).getByRole('combobox', { name: 'Made for' })).toHaveText(
    'My own settings',
  );
});

test('takes a size and a name of one’s own', async ({ studio }) => {
  const { page } = documentIn(await saveDocument(studio)) as Doc;
  await openExport(studio);
  await panel(studio).getByRole('radio', { name: 'PNG' }).click();
  await choose(studio, 'Size', 'A size of my own');
  await type(studio, 'Width', '1000');
  await expect(facts(studio)).toContainText('1000 × ');
  await type(studio, 'Name', 'Élégie: 4/5');
  const asked = studio.evaluate(
    () =>
      new Promise((done) => {
        const onClick = ({ target }: Event) => {
          if (!(target instanceof HTMLAnchorElement && target.download)) return;
          document.removeEventListener('click', onClick, true);
          done(target.download);
        };
        document.addEventListener('click', onClick, true);
      }),
  );
  const file = await save(studio, 'PNG');
  expect(await asked).toBe('Élégie- 4-5.png');
  // WebKit on newer systems saves a space as an underscore.
  expect(file.name.replace('_', ' ')).toBe('Élégie- 4-5.png');
  const [width, height] = sizeOf(file);
  expect(width).toBe(1000);
  expect(height).toBe(Math.round((1000 * page.height) / page.width));

  await type(studio, 'To the inch', '200');
  await expect(facts(studio)).toContainText('at 200 dpi');
  // Larger than any browser can draw. The panel says what it makes of it.
  await type(studio, 'Height', '99999');
  await expect(facts(studio)).toContainText('× 12000 px');
  await type(studio, 'Name', '');
  await panel(studio).getByRole('radio', { name: 'SVG' }).click();
  expect((await save(studio, 'SVG')).name).toBe('ballast.svg');
});

test('writes a WebP where the browser can, and leaves the paper out', async ({ studio }) => {
  const can = await studio.evaluate(async () => {
    const canvas = new OffscreenCanvas(1, 1);
    canvas.getContext('2d');
    return (await canvas.convertToBlob({ type: 'image/webp' })).type === 'image/webp';
  });
  await openExport(studio);
  await expect(panel(studio).getByRole('radio', { name: 'WebP' })).toHaveCount(can ? 1 : 0);
  if (!can) return;
  await panel(studio).getByRole('switch', { name: 'Leave out the paper' }).click();
  const { bytes, name } = await exportAs(studio, 'WebP');
  expect(name).toBe('ballast.webp');
  expect([bytes.toString('latin1', 0, 4), bytes.toString('latin1', 8, 12)]).toEqual([
    'RIFF',
    'WEBP',
  ]);
  const corner = await studio.evaluate(async (base64) => {
    const raw = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([raw], { type: 'image/webp' }));
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    context?.drawImage(bitmap, -4, -4);
    return context?.getImageData(0, 0, 1, 1).data[3];
  }, bytes.toString('base64'));
  expect(corner).toBe(0);
});

test('can be stopped, and works again after it', async ({ studio }) => {
  test.slow();
  await openExport(studio);
  await panel(studio).getByRole('radio', { name: 'PNG' }).click();
  await choose(studio, 'Size', 'A size of my own');
  await type(studio, 'Height', '12000');
  const files: string[] = [];
  studio.on('download', (file) => files.push(file.suggestedFilename()));
  await panel(studio).getByRole('button', { name: 'Save PNG' }).click();
  // The page still answers while it draws.
  await panel(studio).getByRole('button', { name: 'Stop' }).click();
  await expect(status(studio)).toHaveText('Stopped. Nothing was saved.');
  await expect(panel(studio).getByRole('button', { name: 'Save PNG' })).toBeFocused();
  expect(files).toEqual([]);
  await exportAs(studio, 'PNG');
});

test('passes a photograph on as it is', async ({ studio }) => {
  const photo = await studio.evaluate(() => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [300, 200];
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    const colours = context.createLinearGradient(0, 0, 300, 200);
    colours.addColorStop(0, '#e02020');
    colours.addColorStop(1, '#2040e0');
    context.fillStyle = colours;
    context.fillRect(0, 0, 300, 200);
    return canvas.toDataURL('image/jpeg').split(',')[1] as string;
  });
  await studio.getByLabel('Picture file').setInputFiles({
    ...{ name: 'fade.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') },
  });
  await expect(studio.getByRole('button', { name: 'Choose another picture' })).toBeVisible();
  await settled(studio);
  const pdf = await exportAs(studio, 'PDF');
  expect(pdf.bytes.toString('latin1')).toContain('/Filter /DCTDecode');
  await expect(facts(studio)).toContainText('1 picture, which stays pixels');
  await expect(facts(studio)).toContainText('pixels to the inch');
  const svg = await exportAs(studio, 'SVG');
  expect(svg.bytes.toString()).toContain('data:image/jpeg;base64,');
  await studio.keyboard.press('Escape');
  await expect(panel(studio)).toBeHidden();
  const [near] = await apart(studio, [{ type: 'image/svg+xml', bytes: svg.bytes }]);
  expect(near).toBeLessThan(0.03);
});

test('says so when the browser cannot draw a picture that large, or not pack it', async ({
  studio,
}) => {
  const files: string[] = [];
  studio.on('download', (file) => files.push(file.suggestedFilename()));
  await openExport(studio);
  // What a canvas past the limit of a browser does: it takes every order and stays empty.
  await studio.evaluate(() => {
    const read = OffscreenCanvasRenderingContext2D.prototype.getImageData;
    Object.assign(window, { read });
    OffscreenCanvasRenderingContext2D.prototype.getImageData = function (...args) {
      const found = read.apply(this, args);
      found.data.fill(0);
      return found;
    };
  });
  for (const kind of ['PNG', 'JPEG']) {
    await panel(studio).getByRole('radio', { name: kind, exact: true }).click();
    await panel(studio)
      .getByRole('button', { name: `Save ${kind}` })
      .click();
    await expect(status(studio)).toContainText('cannot make a picture that large');
  }
  // What one does that cannot write a kind of file: it hands over another.
  await studio.evaluate(() => {
    OffscreenCanvasRenderingContext2D.prototype.getImageData = (
      window as unknown as { read: OffscreenCanvasRenderingContext2D['getImageData'] }
    ).read;
    OffscreenCanvas.prototype.convertToBlob = async () => new Blob([], { type: 'image/png' });
  });
  await panel(studio).getByRole('button', { name: 'Save JPEG' }).click();
  await expect(status(studio)).toContainText('cannot make a picture that large');
  expect(files).toEqual([]);
  // The sheet itself is as it was, and other files still work.
  await exportAs(studio, 'SVG');
});

test('makes one file at a time, and goes on while the panel is closed', async ({ studio }) => {
  const files: string[] = [];
  studio.on('download', (file) => files.push(file.suggestedFilename()));
  // Holds the encoder until the test lets go, so there is time to be impatient on any machine.
  await studio.evaluate(() => {
    const encode = OffscreenCanvas.prototype.convertToBlob;
    const held = new Promise<void>((letGo) => Object.assign(window, { letGo }));
    OffscreenCanvas.prototype.convertToBlob = async function (...args) {
      await held;
      return encode.apply(this, args);
    };
  });
  await openExport(studio);
  const jpeg = panel(studio).getByRole('radio', { name: 'JPEG' });
  await jpeg.click();
  // Small, so that packing it takes no time worth waiting for.
  await panel(studio).getByRole('combobox', { name: 'Size' }).click();
  await studio.getByRole('option', { name: 'A size of my own' }).click();
  const height = panel(studio).getByRole('textbox', { name: 'Height' });
  await height.fill('600');
  await height.press('Enter');
  await panel(studio).getByRole('button', { name: 'Save JPEG' }).dblclick();
  await expect(jpeg).toBeDisabled();
  await studio.keyboard.press('Escape');
  await expect(panel(studio)).toBeHidden();
  await openExport(studio);
  await expect(panel(studio).getByRole('button', { name: 'Stop' })).toBeVisible();
  expect(files).toEqual([]);
  await studio.evaluate(() => (window as unknown as { letGo(): void }).letGo());
  await expect(status(studio)).toContainText('Saved ballast.jpg');
  await expect(panel(studio).getByRole('button', { name: 'Save JPEG' })).toBeEnabled();
  expect(files).toEqual(['ballast.jpg']);
});

test('takes two quick presses for one, however soon the first file is there', async ({
  studio,
}) => {
  const files: string[] = [];
  studio.on('download', (file) => files.push(file.suggestedFilename()));
  await openExport(studio);
  await panel(studio).getByRole('radio', { name: 'SVG' }).click();
  const save = panel(studio).getByRole('button', { name: 'Save SVG' });
  await save.click();
  await expect(status(studio)).toContainText('Saved ballast.svg');
  // The second press of a slow double click comes when the first file is already saved.
  await save.dispatchEvent('click', { detail: 2 });
  await expect(status(studio)).toContainText('Saved ballast.svg');
  await save.click();
  await expect.poll(() => files.length).toBe(2);
  expect(files).toEqual(['ballast.svg', 'ballast.svg']);
});

test('saves from a small window, with the message in sight', async ({ studio }) => {
  for (const [width, height] of [
    [320, 640],
    [844, 390],
  ] as const) {
    await studio.setViewportSize({ width, height });
    await settled(studio);
    await openExport(studio);
    for (const kind of ['PNG', 'SVG'] as const) {
      await panel(studio).getByRole('radio', { name: kind, exact: true }).click();
      await save(studio, kind);
      const message = status(studio);
      await expect(message).toContainText('Saved ballast');
      await message.scrollIntoViewIfNeeded();
      await expect(message).toBeInViewport({ ratio: 1 });
      // Whatever lies on top of the middle of the message has to be the message.
      expect(
        await message.evaluate((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          const top = document.elementFromPoint(x + width / 2, y + height / 2);
          return element.contains(top);
        }),
      ).toBe(true);
    }
    const box = await panel(studio).boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true);
    await studio.keyboard.press('Escape');
    await expect(panel(studio)).toBeHidden();
  }
});
