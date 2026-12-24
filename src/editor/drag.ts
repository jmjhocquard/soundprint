import type { Placement } from '../doc/page.ts';
import { matrixOf } from '../scene/matrix.ts';
import { type Edges, edgesOf, type Handle, inFrame, pulled, sized, tidyTurn } from './geometry.ts';
import { type Axis, type Line, type Lines, linesAt, snapEdge } from './snap.ts';

export interface Pull {
  /** Keeps the proportions. */
  even: boolean;
  centred: boolean;
}

export type Marked = Line & { axis: Axis };

const isSquare = (turn: number) => turn % 90 === 0;

/**
 * The box a handle leads to when the pointer has gone `dx`, `dy` across the
 * page. The edges that move catch on lines within `reach`.
 */
export function pullTo(
  place: Placement,
  handle: Handle,
  dx: number,
  dy: number,
  how: Pull,
  snap: { lines: Lines; reach: number } | null,
): { place: Placement; lines: readonly Marked[] } {
  const go = (x: number, y: number) => {
    const local = inFrame(place, x, y);
    return pulled(place, handle, local.dx, local.dy, how);
  };
  const free = go(dx, dy);
  if (!snap || !isSquare(place.turn)) return { place: free, lines: [] };
  // Which way the handle points on the page.
  const [a, b, c, d] = matrixOf(place);
  const way = { x: a * handle.x + c * handle.y, y: b * handle.x + d * handle.y };
  const edge = (edges: Edges, axis: Axis) =>
    axis === 'x' ? edges[way.x > 0 ? 'right' : 'left'] : edges[way.y > 0 ? 'bottom' : 'top'];
  const at = edgesOf(free);
  const by = (axis: Axis) => {
    if (way[axis] === 0) return 0;
    const here = edge(at, axis);
    return snapEdge(here, snap.lines[axis], snap.reach) - here;
  };
  const step = { x: by('x'), y: by('y') };
  let next = free;
  const corner = handle.x !== 0 && handle.y !== 0;
  if (how.even && corner) {
    // Only one edge can be met without giving up the proportions: the nearer one.
    const axis = [step.x, step.y].every(Boolean)
      ? Math.abs(step.x) <= Math.abs(step.y)
        ? 'x'
        : 'y'
      : step.x
        ? 'x'
        : 'y';
    const size = axis === 'x' ? at.right - at.left : at.bottom - at.top;
    const grown = size + step[axis] * way[axis] * (how.centred ? 2 : 1);
    const scale = grown / size;
    if (scale > 0) {
      next = sized(place, handle, free.width * scale, free.height * scale, how.centred);
    }
  } else if (step.x || step.y) {
    next = go(dx + step.x, dy + step.y);
  }
  const met = edgesOf(next);
  const lines = (['x', 'y'] as const).flatMap((axis) =>
    way[axis] === 0 ? [] : linesAt(edge(met, axis), snap.lines[axis], axis),
  );
  return { place: next, lines };
}

/** How far to turn a box so that its handle follows the pointer, which began at `from`. */
export function turnTo(
  { x, y, turn }: Placement,
  from: { x: number; y: number },
  to: { x: number; y: number },
  { steps, snap }: { steps: boolean; snap: boolean },
): number {
  const angle = (point: { x: number; y: number }) =>
    (Math.atan2(point.y - y, point.x - x) * 180) / Math.PI;
  const raw = turn + angle(to) - angle(from);
  if (steps) return tidyTurn(Math.round(raw / 15) * 15 - turn);
  const quarter = Math.round(raw / 90) * 90;
  if (snap && Math.abs(raw - quarter) < 2) return tidyTurn(quarter - turn);
  // A tenth of a degree is as fine as it is shown.
  return tidyTurn(Math.round(raw * 10) / 10 - turn);
}
