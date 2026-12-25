import type { Curve, Doc, Page, ShapeObject, TextObject } from '../doc/types.ts';
import type { Evaluated } from '../scene/evaluate.ts';
import {
  lineLength,
  mapOutline,
  readPath,
  shapeOutline,
  topOf,
  writePath,
} from '../scene/outline.ts';
import { type TextBlock, unbrokenWidth } from '../text/layout.ts';
import { adjust } from './adjust.ts';
import { setStyle } from './type.ts';

/** Lines that a text can run along, in a box of 1000 by 1000. */
export interface Line {
  id: string;
  name: string;
  path: string;
  /** Height of its box, as a share of the width it starts with. */
  tall: number;
}

/** From the outside to the middle, a quarter of a turn for each curve. */
function spiral(turns: number, inner: number): string {
  const quarters = turns * 4;
  const at = (i: number): [number, number, number, number] => {
    const angle = (i / 2) * Math.PI - Math.PI / 2;
    const reach = 500 * (1 - (1 - inner) * (i / quarters));
    // Which way the line runs there: round, and a little inwards.
    const inwards = (-500 * (1 - inner)) / (quarters * (Math.PI / 2));
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [dx, dy] = [inwards * cos - reach * sin, inwards * sin + reach * cos];
    return [500 + reach * cos, 500 + reach * sin, dx, dy];
  };
  const out = [0, ...at(0).slice(0, 2)];
  // The handles of a curve that runs through its ends at the right speed.
  const third = Math.PI / 6;
  for (let i = 0; i < quarters; i++) {
    const [[ax, ay, adx, ady], [bx, by, bdx, bdy]] = [at(i), at(i + 1)];
    out.push(3, ax + adx * third, ay + ady * third, bx - bdx * third, by - bdy * third, bx, by);
  }
  return writePath(out);
}

export const LINES: readonly Line[] = [
  {
    ...{ id: 'wave', name: 'Wave', tall: 0.25 },
    path: 'M0 500C160 0 340 0 500 500C660 1000 840 1000 1000 500',
  },
  { id: 'rise', name: 'Rise', tall: 0.4, path: 'M0 1000C500 1000 500 0 1000 0' },
  { id: 'fall', name: 'Fall', tall: 0.4, path: 'M0 0C500 0 500 1000 1000 1000' },
  { id: 'steps', name: 'Steps', tall: 0.3, path: 'M0 1000L333 1000L333 500L667 500L667 0L1000 0' },
  { id: 'spiral', name: 'Spiral', tall: 1, path: spiral(3, 0.3) },
];

export const lineOf = (path: string): Line | undefined => LINES.find((line) => line.path === path);

/**
 * Sets a text along a line, large enough for all its words. When the sheet has no
 * room for that, it is the words that give way.
 */
export function setLine(
  object: TextObject,
  { path, tall }: Line,
  block: TextBlock | undefined,
  page: Pick<Page, 'width' | 'height'>,
): TextObject {
  const { curve, sizing } = object;
  const now = curve?.kind === 'path' ? curve : { at: 0.5, inside: false };
  const size = sizing.mode === 'fit' && block?.lines.length ? block.size : object.style.size;
  // Width of the words for each unit of their size.
  const wide = block ? unbrokenWidth(block) : 0;
  const outline = mapOutline(readPath(path) ?? [], (x, y) => [x / 1000, (y / 1000) * tall]);
  const long = lineLength(outline) || 1;
  // A little longer than the words, or the last letter would hang over the end.
  const wanted = Math.max((wide * size * 1.04) / long, size * 2);
  const width = Math.min(wanted, page.width * 0.9, (page.height * 0.9) / tall);
  const type = wide > 0 ? Math.min(size, (width * long) / (wide * 1.04)) : size;
  const inside = (at: number, room: number, whole: number) =>
    Math.min(Math.max(at, room / 2), Math.max(whole - room / 2, room / 2));
  const { place } = object;
  return {
    ...setStyle(object, { size: type }),
    ...(sizing.mode === 'fit' && { sizing: { mode: 'natural' } as const }),
    place: {
      ...{ ...place, width, height: width * tall },
      x: inside(place.x, width, page.width),
      y: inside(place.y, width * tall, page.height),
    },
    curve: { ...now, kind: 'path', path },
  };
}

/**
 * The line of a shape as it is drawn, for the words to stand on. A mirrored
 * shape has a mirrored line. The words themselves are never mirrored.
 */
function curveOf(shape: ShapeObject): Curve | null {
  const { width, height, flipX, flipY } = shape.place;
  if (shape.shape === 'ellipse') return { kind: 'circle', at: 0, inside: false };
  const outline = shapeOutline(shape, width, height);
  const long = lineLength(outline);
  if (long === 0) return null;
  const share = (at: number, whole: number) => (whole > 0 ? (at / whole) * 1000 : 0);
  const path = writePath(
    mapOutline(outline, (x, y) => [
      share(flipX ? width - x : x, width),
      share(flipY ? height - y : y, height),
    ]),
  );
  // Around a ring the words start out over its top, which is where most rings start.
  const closed = path.includes('Z');
  let at = closed ? 0 : 0.5;
  if (shape.shape === 'rect') at = (width / 2 - (outline[1] as number)) / long;
  // Turned over, the top is where the bottom was.
  if (closed && flipY) at = topOf(outline, (x, y) => [flipX ? width - x : x, height - y]);
  // A mirrored ring runs the other way round, a line to the other side. Going
  // against it keeps the words outside, and upright.
  return { kind: 'path', path, at, inside: closed ? !!flipX !== !!flipY : !!flipX };
}

/** Puts a text onto the line of a shape. The shape stays, and can be hidden or removed. */
export function putOnShape(doc: Doc, seen: Evaluated, textId: string, shapeId: string): Doc {
  const shape = seen.objects.get(shapeId);
  if (shape?.kind !== 'shape') return doc;
  const curve = curveOf(shape);
  if (!curve) return doc;
  return adjust(doc, seen, [textId], (leaf) => {
    if (leaf.kind !== 'text') return leaf;
    const block = seen.blocks.get(leaf.id);
    const fitted = leaf.sizing.mode === 'fit' && block?.lines.length;
    const { x, y, width, height, turn } = shape.place;
    return {
      ...(fitted ? setStyle(leaf, { size: block.size }) : leaf),
      ...(leaf.sizing.mode === 'fit' && { sizing: { mode: 'natural' } as const }),
      place: { ...leaf.place, x, y, width, height, turn },
      curve,
    };
  });
}
