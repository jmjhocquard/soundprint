import AxeBuilder from '@axe-core/playwright';
import { choose, expect, poster, test } from './app.ts';

test('has no accessibility violations axe can find', async ({ app }) => {
  const scan = async () => {
    // Colours are only final once nothing is fading. Awaiting `finished` would throw whenever a
    // transition is cancelled part-way, so wait until none is running.
    const running = () =>
      document.getAnimations().filter((item) => item.playState === 'running').length;
    await expect.poll(() => app.evaluate(running)).toBe(0);
    return (await new AxeBuilder({ page: app }).analyze()).violations;
  };
  expect(await scan()).toEqual([]);
  await app.getByLabel('Title').fill('夜のバス');
  await choose(app, { name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('nope') });
  await expect(app.getByRole('alert')).toBeVisible();
  expect(await scan()).toEqual([]);
});

test('fits the window in every shape', async ({ app }) => {
  for (const shape of ['1:1', '2:3', '16:9', '4:5']) {
    await app.getByRole('radio', { name: shape, exact: true }).click();
    const overflow = await app.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const wall = await app.locator('main').boundingBox();
    const sheet = await poster(app).boundingBox();
    if (!wall || !sheet) throw new Error('The poster is not on screen.');
    const [width = 0, height = 1] = shape.split(':').map(Number);
    expect(sheet.width / sheet.height).toBeCloseTo(width / height, 1);
    expect(sheet.x).toBeGreaterThanOrEqual(wall.x);
    expect(sheet.y).toBeGreaterThanOrEqual(wall.y);
    expect(sheet.x + sheet.width).toBeLessThanOrEqual(wall.x + wall.width);
    expect(sheet.y + sheet.height).toBeLessThanOrEqual(wall.y + wall.height);
  }
});

test('never covers a control with the export message', async ({ app }) => {
  await app.getByLabel('Title').fill('The long slow train that never quite arrives at the station');
  await app.getByRole('button', { name: 'Export SVG' }).click();
  await expect(app.getByText('Exported the-long-slow')).toBeVisible();
  const last = app.getByRole('radio', { name: '3000 px' });
  await app.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await last.scrollIntoViewIfNeeded();
  const control = await last.boundingBox();
  const bar = await app.locator('footer').boundingBox();
  if (!control || !bar) throw new Error('The controls are not on screen.');
  expect(control.y + control.height).toBeLessThanOrEqual(bar.y);
});

test('keeps the poster and the export buttons in view while controls scroll', async ({ app }) => {
  await app.getByRole('slider', { name: 'Detail' }).focus();
  await expect(poster(app)).toBeInViewport({ ratio: 0.9 });
  await expect(app.getByRole('button', { name: 'Export PNG' })).toBeInViewport({ ratio: 1 });
});
