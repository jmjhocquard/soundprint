import type { Placement } from '../doc/page.ts';
import { boundsOf } from '../doc/page.ts';
import type { ArtObject, Leaf, TextObject } from '../doc/types.ts';
import { at, invert, matrixOf } from '../scene/matrix.ts';

/** Left, top, right and bottom on the page, in millimetres. */
export interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function edgesOf(place: Placement): Edges {
  const { width, height } = boundsOf(place);
  return {
    left: place.x - width / 2,
    top: place.y - height / 2,
    right: place.x + width / 2,
    bottom: place.y + height / 2,
  };
}

export function around(list: readonly Edges[]): Edges | null {
  if (list.length === 0) return null;
  return {
    left: Math.min(...list.map(({ left }) => left)),
    top: Math.min(...list.map(({ top }) => top)),
    right: Math.max(...list.map(({ right }) => right)),
    bottom: Math.max(...list.map(({ bottom }) => bottom)),
  };
}

export const boundsOfAll = (objects: readonly Leaf[]): Edges | null =>
  around(objects.map(({ place }) => edgesOf(place)));

export const frameOf = ({ left, top, right, bottom }: Edges): Placement => ({
  x: (left + right) / 2,
  y: (top + bottom) / 2,
  width: right - left,
  height: bottom - top,
  turn: 0,
  flipX: false,
  flipY: false,
});

/** Whether a point of the page falls on a box, or within `reach` of it. */
export function covers(place: Placement, x: number, y: number, reach = 0): boolean {
  const { width, height } = place;
  // A line has no height, so its matrix is taken without the size.
  const back = invert(matrixOf({ ...place, width: 0, height: 0 }));
  if (!back) return false;
  const [dx, dy] = at(back, x, y);
  return Math.abs(dx) <= width / 2 + reach && Math.abs(dy) <= height / 2 + reach;
}

/** Where a pointer went, seen from an object that is turned or mirrored. */
export function inFrame({ turn, flipX, flipY }: Placement, dx: number, dy: number) {
  const angle = (-turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return {
    dx: (dx * cos - dy * sin) * (flipX ? -1 : 1),
    dy: (dx * sin + dy * cos) * (flipY ? -1 : 1),
  };
}

const wrap = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;
/** Tidy enough that a quarter turn is exactly one. */
export const tidyTurn = (degrees: number) => Math.round(wrap(degrees) * 1e4) / 1e4 + 0;

export const moved = <T extends Leaf>(object: T, dx: number, dy: number): T => ({
  ...object,
  place: { ...object.place, x: object.place.x + dx, y: object.place.y + dy },
});

export function turned<T extends Leaf>(object: T, cx: number, cy: number, degrees: number): T {
  const { place } = object;
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [dx, dy] = [place.x - cx, place.y - cy];
  return {
    ...object,
    place: {
      ...place,
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos,
      turn: tidyTurn(place.turn + degrees),
    },
  };
}

/** Mirrors on the page, whatever way the object is turned, about an upright or level line. */
export function mirrored<T extends Leaf>(object: T, axis: 'x' | 'y', line: number): T {
  const { place } = object;
  const flip = axis === 'x' ? 'flipX' : 'flipY';
  return {
    ...object,
    place: {
      ...place,
      [axis]: 2 * line - place[axis],
      [flip]: !place[flip],
      turn: tidyTurn(-place.turn),
    },
  };
}

/** Everything about an object `scale` times as large, about a point of the page. */
export function scaled<T extends Leaf>(object: T, cx: number, cy: number, scale: number): T {
  const { place } = object;
  const out: Leaf = {
    ...object,
    place: {
      ...place,
      x: cx + (place.x - cx) * scale,
      y: cy + (place.y - cy) * scale,
      width: place.width * scale,
      height: place.height * scale,
    },
  };
  switch (out.kind) {
    case 'art':
      return { ...out, ...artScale(out, scale) } as T;
    case 'text':
      return {
        ...out,
        style: { ...out.style, size: out.style.size * scale },
        strokeWidth: out.strokeWidth * scale,
      } as T;
    case 'shape':
      return {
        ...out,
        strokeWidth: out.strokeWidth * scale,
        ...(out.corner !== undefined && { corner: out.corner * scale }),
      } as T;
    case 'texture':
      return { ...out, grain: out.grain * scale } as T;
    default:
      return out as T;
  }
}

const artScale = ({ line, slip }: ArtObject, scale: number) => ({
  line: line * scale,
  ...(slip !== undefined && { slip: slip * scale }),
});

/** A corner or side of a box: -1, 0 or 1 across and down. */
export interface Handle {
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
}

export const HANDLES: readonly Handle[] = [
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
];

/** Whether the text alone decides how high its box is, and with it which handles make sense. */
const growsDown = ({ sizing, curve }: TextObject) =>
  !curve && (sizing.mode === 'natural' || sizing.mode === 'width');

export const handlesOf = (object: Leaf): readonly Handle[] =>
  object.kind === 'text' && growsDown(object)
    ? HANDLES.filter(({ x }) => x !== 0)
    : object.kind === 'shape' && object.shape === 'line'
      ? HANDLES.filter(({ y }) => y === 0)
      : HANDLES;

/** Whether a corner keeps the proportions unless Shift says otherwise. */
export const keepsShape = (object: Leaf): boolean => {
  if (object.kind === 'text') return growsDown(object) || Boolean(object.curve);
  return object.kind === 'art' || object.kind === 'image';
};

const LEAST = 0.5;

/** The box a drag of one handle leads to. `dx` and `dy` are in the object's own directions. */
export function pulled(
  place: Placement,
  handle: Handle,
  dx: number,
  dy: number,
  { even, centred }: { even: boolean; centred: boolean },
): Placement {
  const both = centred ? 2 : 1;
  let width = place.width + handle.x * dx * both;
  let height = place.height + handle.y * dy * both;
  if (even && handle.x !== 0 && handle.y !== 0) {
    // Along the diagonal, so that neither side leads.
    const [w, h] = [place.width, place.height];
    const scale = (width * w + height * h) / (w * w + h * h);
    const least = LEAST / Math.min(w, h);
    width = w * Math.max(least, scale);
    height = h * Math.max(least, scale);
  }
  return sized(place, handle, width, height, centred);
}

/** The same box with another size, held at the side or corner opposite to a handle. */
export function sized(
  place: Placement,
  handle: Handle,
  width: number,
  height: number,
  centred = false,
): Placement {
  const next = {
    width: handle.x === 0 ? place.width : Math.max(LEAST, width),
    height: handle.y === 0 ? place.height : Math.max(LEAST, height),
  };
  const [a, b, c, d] = matrixOf(place);
  const dx = centred ? 0 : (handle.x * (next.width - place.width)) / 2;
  const dy = centred ? 0 : (handle.y * (next.height - place.height)) / 2;
  return { ...place, ...next, x: place.x + a * dx + c * dy, y: place.y + b * dx + d * dy };
}

/** Gives an object the box a handle was dragged to, in the way its kind takes a new size. */
export function resized(object: Leaf, place: Placement, handle: Handle): Leaf {
  const across = place.width / object.place.width;
  const down = place.height / object.place.height;
  const corner = handle.x !== 0 && handle.y !== 0;
  const even = corner && Math.abs(across - down) < 1e-6 * across;
  if (object.kind === 'art') {
    // In proportion nothing has to be drawn again: the same picture, larger.
    return { ...object, place, ...(even && artScale(object, across)) };
  }
  if (object.kind !== 'text') return { ...object, place };
  const { sizing, style, curve } = object;
  if (curve) {
    return { ...object, place, ...(even && { style: { ...style, size: style.size * across } }) };
  }
  if (sizing.mode === 'fit' || sizing.mode === 'box') return { ...object, place };
  if (corner) return { ...object, place, style: { ...style, size: style.size * across } };
  // Pulled at its side, a text gets lines of that width.
  return { ...object, place, ...(sizing.mode === 'natural' && { sizing: { mode: 'width' } }) };
}
