import type { Placement } from '../doc/page.ts';

/** `x' = a x + c y + e`, `y' = b x + d y + f`, as canvas, SVG and PDF write it. */
export type Matrix = readonly [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** First `inner`, then `outer`. */
export function times(outer: Matrix, inner: Matrix): Matrix {
  const [a, b, c, d, e, f] = outer;
  const [g, h, i, j, k, l] = inner;
  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ];
}

export const at = ([a, b, c, d, e, f]: Matrix, x: number, y: number): readonly [number, number] => [
  a * x + c * y + e,
  b * x + d * y + f,
];

/** Null where nothing can be turned back, as with a box without a width. */
export function invert([a, b, c, d, e, f]: Matrix): Matrix | null {
  const area = a * d - b * c;
  if (!Number.isFinite(1 / area)) return null;
  return [d / area, -b / area, -c / area, a / area, (c * f - d * e) / area, (b * e - a * f) / area];
}

/** Exact at quarter turns, where `Math.cos` leaves a trace. */
function turned(degrees: number): readonly [number, number] {
  const quarter = (((degrees % 360) + 360) % 360) / 90;
  if (Number.isInteger(quarter)) {
    return [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ][quarter] as [number, number];
  }
  const angle = (degrees * Math.PI) / 180;
  return [Math.cos(angle), Math.sin(angle)];
}

/** From an object's own box, its corner at the origin, to the page. */
export function matrixOf({ x, y, width, height, turn, flipX, flipY }: Placement): Matrix {
  const [cos, sin] = turned(turn);
  const [sx, sy] = [flipX ? -1 : 1, flipY ? -1 : 1];
  const [a, b, c, d] = [cos * sx, sin * sx, -sin * sy, cos * sy];
  const [w, h] = [width / 2, height / 2];
  return [a, b, c, d, x - a * w - c * h, y - b * w - d * h];
}
