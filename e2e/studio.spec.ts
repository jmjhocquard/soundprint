import {
  apart,
  documentIn,
  drag,
  expect,
  exportAs,
  has,
  middle,
  objects,
  openDocument,
  opened,
  pdfPicture,
  saveDocument,
  selected,
  settled,
  stage,
  test,
} from './studio.ts';

/** Nearer than this, two pictures of a sheet are the same one. */
const SAME = 0.012;

test('moves an object, exports what is seen, and opens it again as it was', async ({
  studio,
  browserName,
  isMobile,
}) => {
  test.slow();
  const before = await objects(studio);
  const title = before.title as (typeof before)[string];
  expect(title.width).toBeGreaterThan(20);
  const from = middle(title);

  // A finger moves only what is selected already.
  if (isMobile) await studio.touchscreen.tap(...from);
  await drag(studio, from, [from[0] + 30, from[1] - 60], { touch: isMobile });
  expect(Object.keys(await selected(studio))).toEqual(['title']);
  const moved = await objects(studio);
  expect(moved.title?.y).toBeLessThan(title.y - 40);
  for (const id of Object.keys(before)) {
    if (id !== 'title') expect(moved[id], `${id} stays where it was`).toEqual(before[id]);
  }

  await studio.getByRole('button', { name: 'Undo move' }).click();
  expect(await objects(studio)).toEqual(before);
  await studio.getByRole('button', { name: 'Redo move' }).click();
  expect(await objects(studio)).toEqual(moved);

  const saved = await saveDocument(studio);
  expect(saved.name).toMatch(/\.soundprint\.json$/);

  const png = await exportAs(studio, 'PNG');
  const svg = await exportAs(studio, 'SVG');
  const pdf = await exportAs(studio, 'PDF');
  expect(pdf.bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(svg.bytes.toString()).not.toMatch(/<text|href="http/);
  await studio.keyboard.press('Escape');
  const files = [
    { type: 'image/png', bytes: png.bytes },
    { type: 'image/svg+xml', bytes: svg.bytes },
  ];
  // Poppler draws the same file everywhere, so one browser is enough.
  if (browserName === 'chromium' && has('pdftoppm')) {
    files.push({ type: 'image/png', bytes: pdfPicture(pdf.bytes) });
  }
  for (const far of await apart(studio, files)) expect(far).toBeLessThan(SAME);

  // The comparison has to notice a title that is somewhere else.
  await studio.getByRole('button', { name: 'Undo move' }).click();
  for (const far of await apart(studio, files)) expect(far).toBeGreaterThan(SAME);

  await openDocument(studio, saved.name, saved.bytes);
  await expect(studio.getByText(`Opened ${saved.name}.`)).toBeVisible();
  expect(await objects(studio)).toEqual(moved);
  for (const far of await apart(studio, files)) expect(far).toBeLessThan(SAME);
  await expect(studio.getByRole('button', { name: 'Undo', exact: true })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  const again = await saveDocument(studio);
  expect(JSON.parse(again.bytes.toString())).toEqual(JSON.parse(saved.bytes.toString()));
});

test('opens a saved sheet after a reload, with its sound', async ({ studio }) => {
  /** Millimetres on the sheet, whatever room the screen leaves it. */
  const across = async () => {
    const { title } = await objects(studio);
    const sheet = await studio.locator('.desk-sheet').boundingBox();
    if (!title || !sheet) throw new Error('There is no title.');
    return ((title.x - sheet.x) / sheet.width) * page.width;
  };
  const { page } = documentIn(await saveDocument(studio));
  const before = await across();
  await stage(studio).focus();
  await studio.keyboard.press('ControlOrMeta+a');
  await studio.keyboard.press('Shift+ArrowRight');
  const saved = await saveDocument(studio);
  await studio.reload();
  await settled(studio);
  await openDocument(studio, saved.name, saved.bytes);
  await opened(studio, saved.name);
  expect((await across()) - before).toBeCloseTo(10, 0);
  const svg = await exportAs(studio, 'SVG');
  const [far] = await apart(studio, [{ type: 'image/svg+xml', bytes: svg.bytes }]);
  expect(far).toBeLessThan(SAME);
});

test('refuses files that are not a sheet, and says so', async ({ studio }) => {
  for (const [bytes, says] of [
    ['{"a":', /not a Soundprint document/],
    ['{"version":99}', /newer Soundprint/],
  ] as const) {
    await openDocument(studio, 'wrong.json', Buffer.from(bytes));
    await expect(studio.getByRole('alert')).toContainText(says);
    await studio.getByRole('button', { name: 'Close', exact: true }).click();
  }
  expect((await objects(studio)).title).toBeDefined();
});

test('types the title on the sheet, as one step', async ({ studio, isMobile }) => {
  const { title } = await objects(studio);
  const at = middle(title as NonNullable<typeof title>);
  if (isMobile) {
    await studio.touchscreen.tap(...at);
    await studio.touchscreen.tap(...at);
  } else await studio.mouse.dblclick(...at);
  const field = studio.locator('.words').getByRole('textbox', { name: 'Title' });
  await expect(field).toBeFocused();
  await field.pressSequentially('Night bus');
  await field.press('Escape');
  await expect(field).toBeHidden();
  await expect(stage(studio)).toBeFocused();
  await settled(studio);
  await expect(studio.getByRole('img', { name: /Night bus/i })).toBeVisible();
  await studio.keyboard.press('ControlOrMeta+z');
  await expect(studio.getByRole('img', { name: /Night bus/i })).toBeHidden();
  await expect(studio.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
});
