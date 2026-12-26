import { type FamilyId, familyOf } from '../art/families.ts';
import type { Reading } from '../art/passage.ts';
import type { Params } from '../art/types.ts';
import type { Placement } from '../doc/page.ts';
import type {
  ArtObject,
  Doc,
  ImageObject,
  ShapeKind,
  ShapeObject,
  TextObject,
  TextureObject,
} from '../doc/types.ts';
import { PRESETS } from '../v1/presets.ts';
import { namer } from './tree.ts';

/** New objects, with settings that already look like something. */

const LOOK = { opacity: 1, blend: 'normal' } as const;

const boxAt = (x: number, y: number, width: number, height: number): Placement => ({
  ...{ x, y, width, height },
  ...{ turn: 0, flipX: false, flipY: false },
});

const shortOf = ({ page }: Doc) => Math.min(page.width, page.height);

/** Settings a form shows itself well with. The oldest forms keep theirs in the presets. */
export function startOf(family: FamilyId, form: string): { params: Params; reading: Reading } {
  const { forms, params } = familyOf(family);
  const { start } = forms.find(({ id }) => id === form) ?? {};
  const middle = Object.fromEntries(
    params.map(({ id, min, max, step, absent }) => [
      id,
      absent ?? Math.round((min + (max - min) * 0.4) / step) * step,
    ]),
  );
  if (start) return { params: { ...middle, ...start.params }, reading: start.reading };
  const looks = PRESETS.map(({ look }) => look).filter((look) => look.family === family);
  const look = looks.find((item) => item.form === form) ?? looks[0];
  return {
    params: { ...middle, ...look?.params },
    reading: look?.reading ?? { floor: 0.1, contrast: 1.2 },
  };
}

export function newText(
  doc: Doc,
  x: number,
  y: number,
  { text = 'Text', width }: { text?: string; width?: number | undefined } = {},
): TextObject {
  const size = shortOf(doc) * 0.045;
  const like = doc.objects.find((object): object is TextObject => object.kind === 'text');
  return {
    ...LOOK,
    kind: 'text',
    id: namer(doc)('text'),
    place: boxAt(width ? x + width / 2 : x, y + size * 0.35, width ?? size * 2, size * 0.7),
    text,
    style: {
      font: like?.style.font ?? 'schibsted-grotesk',
      axes: like?.style.axes ?? { wght: 900 },
      ...{ italic: false, size, tracking: 0, leading: 1.15, paragraph: 0 },
      ...{ case: 'typed', align: 'start', features: {} },
    },
    sizing: width ? { mode: 'width' } : { mode: 'natural' },
    ...{ fill: 'ink1', stroke: 'none', strokeWidth: 0 },
  };
}

export function newShape(doc: Doc, shape: ShapeKind, place: Placement): ShapeObject {
  const line = shape === 'line' || shape === 'arc';
  return {
    ...LOOK,
    ...{ kind: 'shape', id: namer(doc)(shape), shape, place },
    fill: line ? 'none' : 'ink1',
    stroke: line ? 'ink1' : 'none',
    strokeWidth: line ? shortOf(doc) * 0.002 : 0,
    ...(shape === 'polygon' && { points: 6 }),
    ...(shape === 'star' && { points: 5, inner: 0.45 }),
    ...(shape === 'arc' && { inner: 270 }),
  };
}

export function newArt(doc: Doc, family: FamilyId, form: string, place: Placement): ArtObject {
  const { params, reading } = startOf(family, form);
  return {
    ...LOOK,
    ...{ kind: 'art', id: namer(doc)('artwork'), place, family, form, params, reading },
    by: 'pitch',
    colours: { kind: 'inks', colours: doc.palette.inks.slice(0, 3).map((_, i) => `ink${i + 1}`) },
    ...{ mappings: [], seed: 0, line: shortOf(doc) / 1000, overprint: true },
  };
}

/** Where something new goes that was drawn from one point to another, or put down with a click. */
export function placeFor(
  doc: Doc,
  shape: ShapeKind | 'art',
  from: { x: number; y: number },
  to: { x: number; y: number },
): Placement {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const usual = shortOf(doc) * (shape === 'art' ? 0.6 : 0.25);
  if (shape === 'line') {
    const far = Math.hypot(dx, dy);
    if (far === 0) return boxAt(from.x, from.y, usual, 1);
    const line = boxAt(from.x + dx / 2, from.y + dy / 2, far, 1);
    return { ...line, turn: Math.round(((Math.atan2(dy, dx) * 180) / Math.PI) * 1e4) / 1e4 + 0 };
  }
  if (dx === 0 && dy === 0) return boxAt(from.x, from.y, usual, usual);
  const [width, height] = [Math.max(1, Math.abs(dx)), Math.max(1, Math.abs(dy))];
  return boxAt(from.x + dx / 2, from.y + dy / 2, width, height);
}

/** A box in the middle of the sheet, as a share of its short side. */
export function middleOf(doc: Doc, across: number, down = across): Placement {
  const { width, height } = doc.page;
  return boxAt(width / 2, height / 2, shortOf(doc) * across, shortOf(doc) * down);
}

/** A picture as large as the sheet has room for, whole and in its own proportions. */
export function newImage(
  doc: Doc,
  asset: string,
  natural: ImageObject['natural'],
  { x, y }: { x: number; y: number } = { x: doc.page.width / 2, y: doc.page.height / 2 },
): ImageObject {
  const { width, height } = doc.page;
  const scale = Math.min((width * 0.6) / natural.width, (height * 0.6) / natural.height);
  return {
    ...LOOK,
    ...{ kind: 'image', id: namer(doc)('picture'), asset, natural },
    place: boxAt(x, y, natural.width * scale, natural.height * scale),
    ...{ fit: 'cover', focus: { x: 0.5, y: 0.5 }, zoom: 1, treatment: 'none', colour: 'ink1' },
  };
}

/** A surface over the whole sheet and its bleed. */
export function newTexture(doc: Doc): TextureObject {
  const { width, height, bleed } = doc.page;
  return {
    ...LOOK,
    ...{ kind: 'texture', id: namer(doc)('texture'), texture: 'grain' },
    place: boxAt(width / 2, height / 2, width + bleed * 2, height + bleed * 2),
    ...{ grain: shortOf(doc) / 500, amount: 0.35, seed: 0, colour: 'ink1' },
  };
}
