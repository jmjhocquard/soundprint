import { same } from '../doc/page.ts';
import type { ShapeKind, ShapeObject } from '../doc/types.ts';

/** What a person does to a shape. Each takes the object as it is seen. */

export const KINDS: readonly { id: ShapeKind; name: string }[] = [
  { id: 'rect', name: 'Rectangle' },
  { id: 'ellipse', name: 'Ellipse' },
  { id: 'polygon', name: 'Polygon' },
  { id: 'star', name: 'Star' },
  { id: 'arc', name: 'Arc' },
  { id: 'line', name: 'Line' },
  { id: 'path', name: 'Drawn shape' },
];

/** Another shape in the same box. `line` is the width a line gets that had none. */
export function setKind(object: ShapeObject, shape: ShapeKind, line: number): ShapeObject {
  // A drawn shape holds its outline, which no other kind has a place for.
  if (shape === object.shape || shape === 'path') return object;
  const { points, inner, corner, path: _, evenOdd: __, ...rest } = object;
  const next: ShapeObject = { ...rest, shape };
  if (shape === 'rect' && corner !== undefined) next.corner = corner;
  if (shape === 'polygon') next.points = points ?? 6;
  if (shape === 'star') Object.assign(next, { points: points ?? 5, inner: 0.45 });
  if (shape === 'arc') next.inner = inner !== undefined && inner > 1 ? inner : 270;
  if ((shape === 'line' || shape === 'arc') && object.stroke === 'none') {
    // An open line has no inside to fill, so its colour goes to the line.
    next.stroke = object.fill === 'none' ? 'ink1' : object.fill;
    next.strokeWidth = object.strokeWidth || line;
    next.fill = 'none';
  }
  const open = object.shape === 'line' || object.shape === 'arc';
  if (open && shape !== 'line' && shape !== 'arc' && object.fill === 'none') {
    next.fill = object.stroke;
    next.stroke = 'none';
  }
  // A line has no height of its own, so its box can be too flat to see.
  if (object.shape === 'line') {
    const { width, height } = object.place;
    if (height < width / 10) next.place = { ...object.place, height: width };
  }
  return next;
}

export type Dash = 'solid' | 'dots' | 'dashes' | 'long' | 'mixed';
export type Cap = NonNullable<ShapeObject['cap']>;

/** Lengths of line and gap, in line widths. Dots are dashes of no length with round ends. */
export const DASHES: readonly { id: Dash; name: string; dash: readonly number[] }[] = [
  { id: 'solid', name: 'Solid', dash: [] },
  { id: 'dots', name: 'Dots', dash: [0, 2] },
  { id: 'dashes', name: 'Dashes', dash: [3, 2] },
  { id: 'long', name: 'Long dashes', dash: [8, 3] },
  { id: 'mixed', name: 'Dash and dot', dash: [6, 2, 1, 2] },
];

export const dashOf = ({ dash }: ShapeObject): Dash | null =>
  DASHES.find((item) => same(item.dash, dash ?? []))?.id ?? null;

export function setDash(object: ShapeObject, id: Dash): ShapeObject {
  const { dash: _, ...rest } = object;
  const chosen = DASHES.find((item) => item.id === id);
  if (!chosen || chosen.dash.length === 0) return rest;
  return { ...rest, dash: chosen.dash, ...(id === 'dots' && { cap: 'round' as const }) };
}
