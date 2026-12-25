import type { Box } from './geometry.ts';

/** Outlines are flat lists: x and y in turn. */
export type Outline = number[];

export const rectangle = (x: number, y: number, width: number, height: number): Outline => [
  ...[x, y, x + width, y],
  ...[x + width, y + height, x, y + height],
];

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

/** Twice the signed area: positive when it turns clockwise on a sheet, where y points down. */
function twiceArea(points: Outline): number {
  let sum = 0;
  const count = points.length;
  for (let i = 0; i < count; i += 2) {
    sum +=
      (points[i] as number) * (points[(i + 3) % count] as number) -
      (points[(i + 2) % count] as number) * (points[i + 1] as number);
  }
  return sum;
}

export const areaOf = (points: Outline): number => Math.abs(twiceArea(points)) / 2;

/**
 * What a convex outline keeps on the side of a line that a normal points to.
 * Empty when less than a triangle is left.
 */
export function clip(outline: Outline, px: number, py: number, nx: number, ny: number): Outline {
  const out = cutAway(outline, -nx, -ny, -(px * nx + py * ny));
  return out.length >= 6 ? out : [];
}

export function centre(outline: Outline): [number, number] {
  let [x, y, total] = [0, 0, 0];
  const count = outline.length;
  const [ox, oy] = [outline[0] as number, outline[1] as number];
  for (let i = 0; i < count; i += 2) {
    const [ax, ay] = [(outline[i] as number) - ox, (outline[i + 1] as number) - oy];
    const bx = (outline[(i + 2) % count] as number) - ox;
    const by = (outline[(i + 3) % count] as number) - oy;
    const part = ax * by - bx * ay;
    x += (ax + bx) * part;
    y += (ay + by) * part;
    total += part;
  }
  return total === 0 ? [ox, oy] : [ox + x / (3 * total), oy + y / (3 * total)];
}

/** Moves every side inwards. Gives an empty outline when nothing is left. */
export function inset(outline: Outline, distance: number): Outline {
  if (distance <= 0) return outline;
  const turn = twiceArea(outline) >= 0 ? 1 : -1;
  let out = outline;
  const count = outline.length;
  for (let i = 0; i < count && out.length; i += 2) {
    const [ax, ay] = [outline[i] as number, outline[i + 1] as number];
    const dx = (outline[(i + 2) % count] as number) - ax;
    const dy = (outline[(i + 3) % count] as number) - ay;
    const long = Math.hypot(dx, dy);
    if (long < 1e-9) continue;
    const [nx, ny] = [(-dy / long) * turn, (dx / long) * turn];
    out = clip(out, ax + nx * distance, ay + ny * distance, nx, ny);
  }
  return out;
}

export function scaleAbout(outline: Outline, x: number, y: number, scale: number): Outline {
  return outline.map((value, i) => (i % 2 ? y + (value - y) * scale : x + (value - x) * scale));
}

/** Rounds the corners. `amount` is 0 for sharp and 1 for as round as the sides allow. */
export function roundCorners(outline: Outline, amount: number, steps = 5): Outline {
  if (amount <= 0) return outline;
  const out: Outline = [];
  const count = outline.length;
  for (let i = 0; i < count; i += 2) {
    const [x, y] = [outline[i] as number, outline[i + 1] as number];
    const back = (i - 2 + count) % count;
    const next = (i + 2) % count;
    const ax = x + (((outline[back] as number) - x) / 2) * amount;
    const ay = y + (((outline[back + 1] as number) - y) / 2) * amount;
    const bx = x + (((outline[next] as number) - x) / 2) * amount;
    const by = y + (((outline[next + 1] as number) - y) / 2) * amount;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const [a, b, c] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
      out.push(a * ax + b * x + c * bx, a * ay + b * y + c * by);
    }
  }
  return out;
}

/** Where a line crosses a convex outline, as two distances along the line, or null. */
export function chord(
  outline: Outline,
  px: number,
  py: number,
  dx: number,
  dy: number,
): [number, number] | null {
  let [from, to] = [Infinity, -Infinity];
  const count = outline.length;
  for (let i = 0; i < count; i += 2) {
    const [ax, ay] = [(outline[i] as number) - px, (outline[i + 1] as number) - py];
    const bx = (outline[(i + 2) % count] as number) - px;
    const by = (outline[(i + 3) % count] as number) - py;
    const a = ax * -dy + ay * dx;
    const b = bx * -dy + by * dx;
    if (a >= 0 === b >= 0) continue;
    const t = a / (a - b);
    const at = (ax + (bx - ax) * t) * dx + (ay + (by - ay) * t) * dy;
    from = Math.min(from, at);
    to = Math.max(to, at);
  }
  return to > from ? [from, to] : null;
}

/**
 * The part of the area nearer to each point than to any other. Points are
 * sorted into a coarse grid and visited ring by ring, so a cell stops looking
 * as soon as nothing further away can cut it.
 */
export function cells(points: readonly [number, number][], area: Outline): Outline[] {
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < area.length; i += 2) {
    left = Math.min(left, area[i] as number);
    right = Math.max(right, area[i] as number);
    top = Math.min(top, area[i + 1] as number);
    bottom = Math.max(bottom, area[i + 1] as number);
  }
  const [width, height] = [right - left, bottom - top];
  const size = Math.sqrt((width * height) / Math.max(1, points.length / 2));
  const columns = Math.max(1, Math.ceil(width / size));
  const rows = Math.max(1, Math.ceil(height / size));
  const bins: number[][] = Array.from({ length: columns * rows }, () => []);
  const bin = (x: number, y: number): [number, number] => [
    Math.max(0, Math.min(columns - 1, Math.floor((x - left) / size))),
    Math.max(0, Math.min(rows - 1, Math.floor((y - top) / size))),
  ];
  points.forEach(([x, y], i) => {
    const [c, r] = bin(x, y);
    (bins[r * columns + c] as number[]).push(i);
  });
  return points.map(([x, y], i) => {
    let cell = area;
    const [c, r] = bin(x, y);
    for (let ring = 0; ring <= Math.max(columns, rows) && cell.length; ring++) {
      let reach = 0;
      for (let k = 0; k < cell.length; k += 2) {
        reach = Math.max(reach, Math.hypot((cell[k] as number) - x, (cell[k + 1] as number) - y));
      }
      if ((ring - 1) * size > reach * 2) break;
      for (let gy = r - ring; gy <= r + ring; gy++) {
        if (gy < 0 || gy >= rows) continue;
        const step = Math.abs(gy - r) === ring ? 1 : Math.max(1, ring * 2);
        for (let gx = c - ring; gx <= c + ring; gx += step) {
          if (gx < 0 || gx >= columns) continue;
          for (const j of bins[gy * columns + gx] as number[]) {
            if (j === i) continue;
            const [ox, oy] = points[j] as [number, number];
            const [dx, dy] = [x - ox, y - oy];
            if (dx === 0 && dy === 0) continue;
            cell = clip(cell, (x + ox) / 2, (y + oy) / 2, dx, dy);
            if (!cell.length) return cell;
          }
        }
      }
    }
    return cell;
  });
}
