import type { Doc, Leaf } from '../doc/types.ts';
import type { Evaluated } from '../scene/evaluate.ts';
import { type Edges, edgesOf } from './geometry.ts';

export type Axis = 'x' | 'y';

/** Something to line up with. */
export interface Line {
  at: number;
  /** What it belongs to, from where to where along itself. The sheet's own lines cross all of it. */
  from: number;
  to: number;
}

/** A gap that is as wide as another one, for the marks that say so. */
export interface Gap {
  axis: Axis;
  from: number;
  to: number;
  /** Where on the other axis the mark goes. */
  at: number;
}

export interface Lines {
  x: readonly Line[];
  y: readonly Line[];
  /** Boxes to keep equal distances to. */
  boxes: readonly Edges[];
}

export interface Snapped {
  dx: number;
  dy: number;
  /** Lines it is on now, to be shown. */
  lines: readonly (Line & { axis: Axis })[];
  gaps: readonly Gap[];
}

export interface SnapTo {
  sheet: boolean;
  guides: boolean;
  grid: boolean;
  objects: boolean;
}

export const SNAP_ALL: SnapTo = { sheet: true, guides: true, grid: true, objects: true };

/** Left edge of every column, or top of every row, with its other edge. */
export function tracks(length: number, margin: number, count: number, gutter: number) {
  const size = (length - margin * 2 - gutter * (count - 1)) / count;
  if (count < 1 || !(size > 0)) return [];
  return Array.from({ length: count }, (_, i) => {
    const start = margin + i * (size + gutter);
    return [start, start + size] as const;
  });
}

/** What there is to line up with, for a drag of some objects. Worked out once, when it begins. */
export function linesOf(
  doc: Doc,
  shown: Evaluated,
  moving: ReadonlySet<string>,
  to: SnapTo = SNAP_ALL,
): Lines {
  const { page, grid, guides } = doc;
  const { width, height, margin, safe, bleed } = page;
  const x: Line[] = [];
  const y: Line[] = [];
  const upright = (...at: number[]) =>
    x.push(...at.map((value) => ({ at: value, from: 0, to: height })));
  const level = (...at: number[]) =>
    y.push(...at.map((value) => ({ at: value, from: 0, to: width })));
  if (to.sheet) {
    upright(0, width / 2, width);
    level(0, height / 2, height);
    for (const inset of [margin, safe]) {
      if (!(inset > 0)) continue;
      upright(inset, width - inset);
      level(inset, height - inset);
    }
    if (bleed > 0) {
      upright(-bleed, width + bleed);
      level(-bleed, height + bleed);
    }
  }
  if (to.guides) {
    upright(...guides.across);
    level(...guides.down);
  }
  if (to.grid && grid.shown) {
    upright(...tracks(width, margin, grid.columns, grid.gutter).flat());
    level(...tracks(height, margin, grid.rows, grid.gutter).flat());
    if (grid.baseline > 0) {
      const count = Math.min(2000, Math.floor((height - margin * 2) / grid.baseline + 1e-6));
      for (let i = 0; i <= count; i++) level(margin + i * grid.baseline);
    }
  }
  const boxes: Edges[] = [];
  if (to.objects) {
    for (const leaf of shown.objects.values()) {
      if (leaf.hidden || moving.has(leaf.id) || leaf.kind === 'texture') continue;
      const box = edgesOf(leaf.place);
      const { left, top, right, bottom } = box;
      // What fills the sheet has the sheet's own edges.
      if (left <= 0 && top <= 0 && right >= width && bottom >= height) continue;
      boxes.push(box);
      for (const at of [left, (left + right) / 2, right]) x.push({ at, from: top, to: bottom });
      for (const at of [top, (top + bottom) / 2, bottom]) y.push({ at, from: left, to: right });
    }
  }
  return { x, y, boxes };
}

interface Nearest {
  by: number;
  distance: number;
}

/** The smallest step that puts one of these places on one of the lines. */
function nearest(places: readonly number[], lines: readonly Line[], reach: number): Nearest | null {
  let best: Nearest | null = null;
  for (const place of places) {
    for (const { at } of lines) {
      const distance = Math.abs(at - place);
      if (distance <= reach && (!best || distance < best.distance - 1e-9)) {
        best = { by: at - place, distance };
      }
    }
  }
  return best;
}

const lying = (places: readonly number[], lines: readonly Line[], axis: Axis) => {
  const found = new Map<number, Line & { axis: Axis }>();
  for (const line of lines) {
    if (!places.some((place) => Math.abs(place - line.at) < 1e-6)) continue;
    const key = Math.round(line.at * 1e5);
    const known = found.get(key);
    found.set(key, {
      ...{ axis, at: line.at },
      from: Math.min(line.from, known?.from ?? line.from),
      to: Math.max(line.to, known?.to ?? line.to),
    });
  }
  return [...found.values()];
};

/** Lines up a box that is being moved. */
export function snapBox(box: Edges, lines: Lines, reach: number): Snapped {
  const across = [box.left, (box.left + box.right) / 2, box.right];
  const down = [box.top, (box.top + box.bottom) / 2, box.bottom];
  const evenX = spacing(box, lines.boxes, 'x', reach);
  const evenY = spacing(box, lines.boxes, 'y', reach);
  const x = closer(nearest(across, lines.x, reach), evenX);
  const y = closer(nearest(down, lines.y, reach), evenY);
  const [dx, dy] = [x?.by ?? 0, y?.by ?? 0];
  const placed = shiftBox(box, dx, dy);
  return {
    dx,
    dy,
    lines: [
      ...lying(
        across.map((at) => at + dx),
        lines.x,
        'x',
      ),
      ...lying(
        down.map((at) => at + dy),
        lines.y,
        'y',
      ),
    ],
    gaps: [
      ...(evenX && Math.abs(evenX.by - dx) < 1e-6 ? evenX.gaps(placed) : []),
      ...(evenY && Math.abs(evenY.by - dy) < 1e-6 ? evenY.gaps(placed) : []),
    ],
  };
}

const shiftBox = ({ left, top, right, bottom }: Edges, dx: number, dy: number): Edges => ({
  ...{ left: left + dx, right: right + dx },
  ...{ top: top + dy, bottom: bottom + dy },
});

const closer = <A extends Nearest, B extends Nearest>(one: A | null, two: B | null) =>
  one && two ? (two.distance < one.distance - 1e-9 ? two : one) : (one ?? two);

/** One edge, for a handle that is being dragged. */
export function snapEdge(place: number, lines: readonly Line[], reach: number): number {
  return place + (nearest([place], lines, reach)?.by ?? 0);
}

export const linesAt = (place: number, lines: readonly Line[], axis: Axis) =>
  lying([place], lines, axis);

interface Even extends Nearest {
  gaps(placed: Edges): Gap[];
}

/** Finds the step that makes the gaps between neighbours in a row or a column equal. */
function spacing(box: Edges, boxes: readonly Edges[], axis: Axis, reach: number): Even | null {
  const [start, end, low, high] =
    axis === 'x'
      ? (['left', 'right', 'top', 'bottom'] as const)
      : (['top', 'bottom', 'left', 'right'] as const);
  const row = boxes
    .filter((other) => other[low] < box[high] && other[high] > box[low])
    .sort((a, b) => a[start] - b[start]);
  const middle = (box[start] + box[end]) / 2;
  const before = row.filter((other) => (other[start] + other[end]) / 2 < middle);
  const after = row.filter((other) => (other[start] + other[end]) / 2 >= middle);
  const size = box[end] - box[start];
  // The one that reaches furthest, not the one that starts last.
  const last = before.reduce<Edges | null>((a, b) => (a && a[end] >= b[end] ? a : b), null);
  const next = after[0];
  const at = (one: Edges, two: Edges) =>
    (Math.max(one[low], two[low]) + Math.min(one[high], two[high])) / 2;
  let best: Even | null = null;
  const offer = (target: number, gaps: (placed: Edges) => Gap[]) => {
    const by = target - box[start];
    const distance = Math.abs(by);
    if (distance <= reach && (!best || distance < best.distance)) best = { by, distance, gaps };
  };
  const gap = (one: Edges, two: Edges): Gap => ({
    ...{ axis, from: one[end], to: two[start], at: at(one, two) },
  });
  if (last && next && next[start] - last[end] >= size) {
    offer((last[end] + next[start] - size) / 2, (placed) => [gap(last, placed), gap(placed, next)]);
  }
  const pair = (one: Edges | undefined | null, two: Edges | undefined | null) =>
    one && two && two[start] > one[end] ? two[start] - one[end] : null;
  const previous = before.filter((other) => last && other[end] <= last[start]).at(-1);
  const rhythm = pair(previous, last);
  if (previous && last && rhythm !== null) {
    offer(last[end] + rhythm, (placed) => [gap(previous, last), gap(last, placed)]);
  }
  const following = after.find((other) => next && other[start] >= next[end]);
  const ahead = pair(next, following);
  if (next && following && ahead !== null) {
    offer(next[start] - ahead - size, (placed) => [gap(placed, next), gap(next, following)]);
  }
  return best;
}

export type Alignment = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';

/** How far each part has to go to line up with a frame. */
export function alignBy(part: Edges, frame: Edges, how: Alignment): { dx: number; dy: number } {
  switch (how) {
    case 'left':
      return { dx: frame.left - part.left, dy: 0 };
    case 'right':
      return { dx: frame.right - part.right, dy: 0 };
    case 'centre':
      return { dx: (frame.left + frame.right - part.left - part.right) / 2, dy: 0 };
    case 'top':
      return { dx: 0, dy: frame.top - part.top };
    case 'bottom':
      return { dx: 0, dy: frame.bottom - part.bottom };
    case 'middle':
      return { dx: 0, dy: (frame.top + frame.bottom - part.top - part.bottom) / 2 };
  }
}

/** Steps that make the gaps between boxes equal. The outer two stay where they are. */
export function distributeBy(parts: readonly Edges[], axis: Axis): number[] {
  const [start, end] = axis === 'x' ? (['left', 'right'] as const) : (['top', 'bottom'] as const);
  const order = [...parts.keys()].sort((a, b) => {
    const [one, two] = [parts[a] as Edges, parts[b] as Edges];
    return one[start] + one[end] - two[start] - two[end];
  });
  const steps = parts.map(() => 0);
  const [first, last] = [parts[order[0] ?? 0], parts[order.at(-1) ?? 0]];
  if (parts.length < 3 || !first || !last) return steps;
  const filled = parts.reduce((sum, part) => sum + part[end] - part[start], 0);
  const gap = (last[end] - first[start] - filled) / (parts.length - 1);
  let at = first[start];
  for (const index of order) {
    const part = parts[index] as Edges;
    steps[index] = at - part[start];
    at += part[end] - part[start] + gap;
  }
  return steps;
}

/** Bounds of whole objects as they are seen, for aligning groups as one thing. */
export const seenLeaves = (leaves: readonly Leaf[], { objects }: Evaluated): Leaf[] =>
  leaves.map((leaf) => objects.get(leaf.id) ?? leaf).filter(({ hidden }) => !hidden);
