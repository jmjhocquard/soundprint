import {
  choose,
  expect,
  family,
  openLibrary,
  picture,
  preset,
  setNumber,
  settled,
  sheet,
  tab,
  test,
  toneFile,
} from './app.ts';

test('draws every family and preset, each unlike the others', async ({ app }) => {
  await openLibrary(app);
  const seen = new Set<string>();
  for (const name of ['Strata', 'Orbit', 'Raster', 'Field', 'Score', 'Phase']) {
    await family(app, name);
    await expect(sheet(app)).toHaveAccessibleName(new RegExp(`\\. ${name}, `));
    const presets = app.getByRole('radiogroup', { name: `${name} presets` }).getByRole('radio');
    const count = await presets.count();
    expect(count).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < count; i++) {
      await presets.nth(i).click();
      seen.add(await picture(app));
    }
  }
  expect(seen.size).toBe(23);
});

test('undoes and redoes, with a whole drag as one step', async ({ app }) => {
  const first = await picture(app);
  await tab(app, 'Shape');
  const relief = app.getByRole('slider', { name: 'Relief' });
  await relief.focus();
  for (let i = 0; i < 5; i++) await relief.press('ArrowLeft');
  const changed = await picture(app);
  expect(changed).not.toBe(first);
  await app.getByRole('button', { name: 'Undo' }).click();
  expect(await picture(app)).toBe(first);
  await expect(app.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await app.getByRole('button', { name: 'Redo' }).click();
  expect(await picture(app)).toBe(changed);
  await app.locator('h1').click();
  await app.keyboard.press('ControlOrMeta+z');
  expect(await picture(app)).toBe(first);
  await app.keyboard.press('ControlOrMeta+Shift+z');
  expect(await picture(app)).toBe(changed);
});

test('repeats a variation from its number and returns to the preset', async ({ app }) => {
  await openLibrary(app);
  await preset(app, 'Longshore');
  const plain = await picture(app);
  const number = app.getByRole('textbox', { name: 'Variation' });
  const vary = async (value: string) => {
    await number.fill(value);
    await number.press('Tab');
    return picture(app);
  };
  const varied = await vary('77');
  expect(varied).not.toBe(plain);
  expect(await vary('1234')).not.toBe(varied);
  expect(await vary('77')).toBe(varied);
  await app.getByRole('button', { name: 'New variation' }).click();
  await expect(number).not.toHaveValue('77');
  await app.getByRole('button', { name: 'Return to Longshore' }).click();
  expect(await picture(app)).toBe(plain);
  await expect(number).toHaveValue('0');
});

test('changes what the sheet prints with every kind of control', async ({ app }) => {
  const seen = new Set([await picture(app)]);
  const changed = async (what: string) => {
    const now = await picture(app);
    expect(seen.has(now), what).toBe(false);
    seen.add(now);
  };
  await tab(app, 'Shape');
  await app.getByRole('radio', { name: 'Registers' }).click();
  await changed('system');
  await setNumber(app, 'Threshold', 55);
  await changed('threshold');
  await app.getByRole('switch', { name: 'Mirror' }).click();
  await changed('mirror');

  await tab(app, 'Colour');
  await app.getByRole('radio', { name: 'Cobalt' }).click();
  await changed('palette');
  await app.getByRole('radio', { name: 'Pitch' }).click();
  await changed('inks');
  await app.getByRole('textbox', { name: 'Paper hex value' }).fill('#224466');
  await changed('paper');

  await tab(app, 'Words');
  await app.getByRole('textbox', { name: 'Title', exact: true }).fill('Changed');
  await changed('title');
  await app.getByRole('radio', { name: 'Gloock' }).click();
  await changed('face');
  await app.getByRole('radio', { name: 'Lowercase' }).click();
  await changed('case');
  await app.getByRole('switch', { name: 'Print the measurements' }).click();
  await changed('measurements');

  await tab(app, 'Sheet');
  await app.getByRole('radio', { name: 'Label' }).click();
  await changed('layout');
  await app.getByRole('radio', { name: /^Square/ }).click();
  await changed('format');
  await setNumber(app, 'End', 20);
  await changed('passage');
});

test('warns when the words are hard to read', async ({ app }) => {
  await tab(app, 'Colour');
  await app.getByRole('textbox', { name: 'Ink 1 hex value' }).fill('#F0B020');
  await expect(app.getByText('hard to read')).toBeVisible();
  await app.getByRole('textbox', { name: 'Ink 1 hex value' }).fill('#101010');
  await expect(app.getByText('hard to read')).toHaveCount(0);
});

test('keeps colours and type through a preset change when asked', async ({ app }) => {
  await tab(app, 'Colour');
  await app.getByRole('radio', { name: 'Bottle' }).click();
  await app.getByRole('button', { name: 'Keep colours across presets' }).click();
  await openLibrary(app);
  await family(app, 'Phase');
  await tab(app, 'Colour');
  await expect(app.getByRole('radio', { name: 'Bottle' })).toBeChecked();
  await app.getByRole('button', { name: 'Keep colours across presets', pressed: true }).click();
  await openLibrary(app);
  await family(app, 'Orbit');
  await tab(app, 'Colour');
  await expect(app.getByRole('radio', { name: 'Bottle' })).not.toBeChecked();
});

test('rebuilds the same sheet from its link', async ({ app, isMobile }) => {
  // Permission to write to the clipboard differs by browser, and the address bar does not.
  await openLibrary(app);
  await family(app, 'Score');
  await tab(app, 'Words');
  await app.getByRole('textbox', { name: 'Title', exact: true }).fill('Été & 夜');
  const before = await picture(app);
  if (isMobile) await app.locator('.sound').click();
  const control = { name: 'Copy settings link' };
  await app.getByRole('button', control).or(app.getByRole('menuitem', control)).click();
  await expect(app.getByText(/^(Link copied|The link is in the address bar)/)).toBeVisible();
  const link = app.url();
  expect(link).toContain('#s=');
  await app.goto('about:blank');
  await app.goto(link);
  await expect(sheet(app)).toHaveAccessibleName(/^Été & 夜\. Score, /);
  expect(await picture(app)).toBe(before);
});

test('follows a link opened in the same tab, and undo goes back', async ({ app, isMobile }) => {
  const opening = await picture(app);
  await openLibrary(app);
  await family(app, 'Phase');
  const linked = await picture(app);
  if (isMobile) await app.locator('.sound').click();
  const control = { name: 'Copy settings link' };
  await app.getByRole('button', control).or(app.getByRole('menuitem', control)).click();
  await expect.poll(() => app.url()).toContain('#s=');
  const { hash } = new URL(app.url());
  await app.getByRole('button', { name: 'Undo' }).click();
  expect(await picture(app)).toBe(opening);
  // Only the part after # changes, so the browser keeps the page.
  const open = (value: string) =>
    app.evaluate((next) => {
      window.location.hash = next;
    }, value);
  await open('');
  await open(hash);
  await expect.poll(() => picture(app)).toBe(linked);
  await open('#s=broken');
  await expect(app.getByText('That link is damaged')).toBeVisible();
  expect(await picture(app)).toBe(linked);
  await app.getByRole('button', { name: 'Undo' }).click();
  expect(await picture(app)).toBe(opening);
});

test('says so when the drawing code cannot load', async ({ page }) => {
  await page.route(/drawing\.worker[\w.-]*\.js$/, (route) => route.abort());
  await page.goto('./');
  await expect(page.getByRole('alert')).toContainText('The drawing code did not load');
  await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false');
});

test('opens on the first sheet when a link is damaged', async ({ page }) => {
  await page.goto('./#s=broken');
  await expect(page.getByText('That link is damaged')).toBeVisible();
  await settled(page);
  await expect(sheet(page)).toHaveAccessibleName(/^Ballast\. Strata, Cutouts/);
});

test('starts over from the opening sheet, and undo brings the work back', async ({
  app,
  isMobile,
}) => {
  const opening = await picture(app);
  await openLibrary(app);
  await family(app, 'Raster');
  const work = await picture(app);
  if (isMobile) await app.locator('.sound').click();
  const control = { name: 'Start over' };
  await app.getByRole('button', control).or(app.getByRole('menuitem', control)).click();
  expect(await picture(app)).toBe(opening);
  await app.getByRole('button', { name: 'Undo' }).click();
  expect(await picture(app)).toBe(work);
});

test('works from the keyboard', async ({ app, isMobile }) => {
  test.skip(isMobile, 'Phones have no keyboard to speak of.');
  const families = app.getByRole('radiogroup', { name: 'Artwork family' });
  await families.getByRole('radio', { name: 'Strata' }).focus();
  await app.keyboard.press('ArrowRight');
  await expect(families.getByRole('radio', { name: 'Orbit' })).toBeChecked();
  await expect(families.getByRole('radio', { name: 'Orbit' })).toBeFocused();
  await app.keyboard.press('Tab');
  await expect(app.getByRole('radio', { name: 'Run-out' })).toBeFocused();

  await app.getByRole('tab', { name: 'Shape' }).focus();
  await app.keyboard.press('ArrowRight');
  await expect(app.getByRole('tab', { name: 'Colour' })).toBeFocused();
  await expect(app.getByRole('radiogroup', { name: 'Palette' })).toBeVisible();

  await app.getByRole('tab', { name: 'Shape' }).press('Enter');
  const slider = app.getByRole('slider', { name: 'Size' });
  await slider.press('End');
  await expect(slider).toHaveAttribute('aria-valuenow', (await slider.getAttribute('max')) ?? '');

  await app.getByRole('button', { name: 'Show the sheet alone' }).press('Enter');
  await expect(app.getByRole('tablist')).toBeHidden();
  await app.keyboard.press('Escape');
  await expect(app.getByRole('tablist')).toBeVisible();
});

test.describe('when drawing fails', () => {
  test('says so, and recovers with undo', async ({ page }) => {
    await page.addInitScript(() => {
      const Original = window.Worker;
      window.Worker = class extends Original {
        override postMessage(message: unknown, transfer?: unknown) {
          const text = JSON.stringify(message);
          // Asks for a sound the worker does not have, which is an error inside it.
          const bad = text.includes('"family":"orbit"') && text.includes('"type":"draw"');
          const sent = bad ? { ...(message as object), sound: 'missing' } : message;
          super.postMessage(sent, transfer as Transferable[]);
        }
      };
    });
    await page.goto('./');
    const before = await picture(page);
    await openLibrary(page);
    await family(page, 'Orbit');
    await expect(page.getByRole('alert')).toContainText('could not be drawn');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await picture(page)).toBe(before);
  });
});

test('gives a new sound a fresh history', async ({ app }) => {
  await openLibrary(app);
  await family(app, 'Field');
  await choose(app, toneFile());
  await expect(sheet(app)).toHaveAccessibleName(/^tone\. Field/);
  await expect(app.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('keeps the focus on buttons that have nothing left to do', async ({ app, isMobile }) => {
  test.skip(isMobile, 'Phones have no keyboard to speak of.');
  await family(app, 'Orbit');
  const undo = app.getByRole('button', { name: 'Undo' });
  await undo.focus();
  await app.keyboard.press('Enter');
  await expect(undo).toBeDisabled();
  await expect(undo).toBeFocused();
  await expect(undo).toHaveAccessibleName('Undo');
});

test('plays with the space bar after choosing a preset or moving a bar', async ({
  app,
  isMobile,
}) => {
  test.skip(isMobile, 'Phones have no keyboard to speak of.');
  await preset(app, 'Longshore');
  await settled(app);
  await app.keyboard.press('Space');
  await expect(app.getByRole('button', { name: 'Pause' })).toBeVisible();
  await app.keyboard.press('Space');
  await expect(app.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(sheet(app)).toHaveAccessibleName(/Registers/);
  await app.getByRole('slider', { name: 'Relief' }).focus();
  await app.keyboard.press('Space');
  await expect(app.getByRole('button', { name: 'Pause' })).toBeVisible();
  // A button keeps the space bar for itself.
  await app.getByRole('button', { name: 'Start over' }).focus();
  await app.keyboard.press('Space');
  await expect(app.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(sheet(app)).toHaveAccessibleName(/Cutouts/);
});

test('describes controls, and announces sounds in a region that is always there', async ({
  app,
}) => {
  await tab(app, 'Shape');
  await expect(app.getByRole('slider', { name: 'Relief' })).toHaveAccessibleDescription(/\w+ \w+/);
  await expect(app.locator('.notes')).toContainText('Ballast is ready.');
});

test('edits a number on a double click instead of resetting it', async ({ app, isMobile }) => {
  test.skip(isMobile, 'There is no double click on a phone.');
  await tab(app, 'Shape');
  await setNumber(app, 'Relief', 40);
  const relief = app.getByRole('slider', { name: 'Relief' });
  await expect(relief).toHaveValue('40');
  await app.getByRole('textbox', { name: 'Relief, exact value' }).dblclick();
  await expect(relief).toHaveValue('40');
  await app.locator('.fader', { has: relief }).locator('.fader-label').dblclick({ force: true });
  await expect(relief).toHaveValue('88');
});

test('keeps drawing while a slider is dragged on slow artwork', async ({ app, isMobile }) => {
  test.skip(isMobile, 'One pointer is enough for this.');
  await family(app, 'Field');
  await preset(app, 'Undertow');
  await settled(app);
  await tab(app, 'Shape');
  const density = app.getByRole('slider', { name: 'Density' });
  const box = await app.locator('.fader', { has: density }).locator('.fader-control').boundingBox();
  if (!box) throw new Error('No bar.');
  // Setting the size of a canvas is how the stage starts every new drawing.
  await app.locator('.sheet canvas').evaluate((canvas) => {
    canvas.dataset.redraws = '0';
    canvas.dataset.jobs = '0';
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: { type?: string }) {
      if (message.type === 'draw') canvas.dataset.jobs = String(Number(canvas.dataset.jobs) + 1);
      post.call(this, message);
    } as typeof post;
    new MutationObserver(() => {
      canvas.dataset.redraws = String(Number(canvas.dataset.redraws) + 1);
    }).observe(canvas, { attributeFilter: ['width'] });
  });
  const y = box.y + box.height / 2;
  await app.mouse.move(box.x + 20, y);
  await app.mouse.down();
  const end = Date.now() + 3000;
  for (let i = 0; Date.now() < end; i++) {
    await app.mouse.move(box.x + 20 + ((i * 3) % (box.width - 40)), y);
    await app.waitForTimeout(12);
  }
  const { jobs, redraws } = await app.locator('.sheet canvas').evaluate((canvas) => ({
    jobs: Number(canvas.dataset.jobs),
    redraws: Number(canvas.dataset.redraws),
  }));
  await app.mouse.up();
  // However slow the machine is, what the worker draws has to be shown. The last job may be under way.
  expect(jobs).toBeGreaterThan(2);
  expect(redraws).toBeGreaterThanOrEqual(jobs - 2);
  // What stays is the last value, not a leftover.
  const last = await picture(app);
  await setNumber(app, 'Density', Number(await density.inputValue()));
  expect(await picture(app)).toBe(last);
});

test('opens the source code without leaving the sheet', async ({ app }) => {
  await app.locator('.sound').click();
  const link = app.getByRole('menuitem', { name: 'Source code on GitHub' });
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('href', /github\.com\/jmjhocquard\/soundprint$/);
});
