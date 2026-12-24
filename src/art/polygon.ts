import type { Box } from './geometry.ts';

/** Outlines are flat lists: x and y in turn. */
export type Outline = number[];

/** What is left of an outline on the side of a straight cut where nx * x + ny * y <= limit. */
export function cutAway(points: Outline, nx: number, ny: number, limit: number): Outline {
  const out: Outline = [];
  const count = points.length / 2;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const [ax, ay] = [points[i * 2] as number, points[i * 2 + 1] as number];
    const [bx, by] = [points[j * 2] as number, points[j * 2 + 1] as number];
    const a = nx * ax + ny * ay - limit;
    const b = nx * bx + ny * by - limit;
    if (a <= 0) out.push(ax, ay);
    if (a < 0 !== b < 0 && a !== 0 && b !== 0) {
      const t = a / (a - b);
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
    }
  }
  return out;
}

/** Four straight cuts, one per side (Sutherland and Hodgman, 1974). */
export function clipToBox(points: Outline, box: Box): Outline {
  const [right, bottom] = [box.x + box.width, box.y + box.height];
  let inside = true;
  for (let i = 0; i < points.length && inside; i += 2) {
    const [x, y] = [points[i] as number, points[i + 1] as number];
    inside = x >= box.x && x <= right && y >= box.y && y <= bottom;
  }
  if (inside) return points;
  let out = cutAway(points, -1, 0, -box.x);
  out = cutAway(out, 1, 0, right);
  out = cutAway(out, 0, -1, -box.y);
  return cutAway(out, 0, 1, bottom);
}

/** A block bent around a centre, between two radii and two angles. `fine` is how far it may miss the true curve. */
export function sector(
  cx: number,
  cy: number,
  inner: number,
  outer: number,
  from: number,
  to: number,
  fine: number,
): Outline {
  // A straight piece misses the curve by the most in its middle.
  const step = 2 * Math.acos(Math.max(0.5, 1 - fine / Math.max(fine, outer)));
  const steps = Math.max(1, Math.ceil(Math.abs(to - from) / step - 1e-6));
  const out: Outline = [];
  for (let i = 0; i <= steps; i++) {
    const angle = from + ((to - from) * i) / steps;
    out.push(cx + outer * Math.cos(angle), cy + outer * Math.sin(angle));
  }
  if (inner <= 0) {
    out.push(cx, cy);
    return out;
  }
  for (let i = steps; i >= 0; i--) {
    const angle = from + ((to - from) * i) / steps;
    out.push(cx + inner * Math.cos(angle), cy + inner * Math.sin(angle));
  }
  return out;
}

/** How far across an outline reaches in one direction: lowest, highest. */
export function extent(points: Outline, nx: number, ny: number): [number, number] {
  let [low, high] = [Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 2) {
    const at = nx * (points[i] as number) + ny * (points[i + 1] as number);
    low = Math.min(low, at);
    high = Math.max(high, at);
  }
  return [low, high];
}

export function areaOf(points: Outline): number {
  let twice = 0;
  const count = points.length / 2;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    twice +=
      (points[i * 2] as number) * (points[j * 2 + 1] as number) -
      (points[j * 2] as number) * (points[i * 2 + 1] as number);
  }
  return Math.abs(twice) / 2;
}
