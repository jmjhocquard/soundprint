export interface Isoline {
  /** Which of the evenly spaced levels this line follows. */
  level: number;
  closed: boolean;
  /** Grid positions, x and y in turn. */
  xy: Float32Array;
}

/**
 * Lines of equal value through a grid, at `count` even levels. One pass over
 * the grid finds every level, so many lines cost little more than a few.
 */
export function isolines(
  values: ArrayLike<number>,
  columns: number,
  rows: number,
  low: number,
  high: number,
  count: number,
): Isoline[] {
  const step = (high - low) / count;
  if (!(step > 0) || columns < 2 || rows < 2) return [];
  const at = (i: number) => ((values[i] as number) - low) / step - 0.5;

  // Each grid edge holds a run of crossings, one per level that passes through it.
  // Edges 2i run right from point i, edges 2i + 1 run down from it.
  const first = new Int32Array(columns * rows * 2);
  const lowest = new Int32Array(columns * rows * 2);
  const xs: number[] = [];
  const ys: number[] = [];
  const levels: number[] = [];
  const cross = (edge: number, a: number, b: number, x: number, y: number, down: boolean) => {
    const from = Math.max(0, Math.floor(Math.min(a, b)) + 1);
    const to = Math.min(count - 1, Math.floor(Math.max(a, b)));
    first[edge] = xs.length;
    lowest[edge] = from;
    for (let level = from; level <= to; level++) {
      const share = (level - a) / (b - a);
      xs.push(down ? x : x + share);
      ys.push(down ? y + share : y);
      levels.push(level);
    }
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      const here = at(i);
      if (c + 1 < columns) cross(i * 2, here, at(i + 1), c, r, false);
      if (r + 1 < rows) cross(i * 2 + 1, here, at(i + columns), c, r, true);
    }
  }

  const next = new Int32Array(xs.length).fill(-1);
  const back = new Int32Array(xs.length).fill(-1);
  const join = (a: number, b: number) => {
    if (next[a] === -1) next[a] = b;
    else back[a] = b;
    if (next[b] === -1) next[b] = a;
    else back[b] = a;
  };
  const node = (edge: number, level: number) =>
    (first[edge] as number) + level - (lowest[edge] as number);
  for (let r = 0; r + 1 < rows; r++) {
    for (let c = 0; c + 1 < columns; c++) {
      const i = r * columns + c;
      const [a, b, d, e] = [at(i), at(i + 1), at(i + columns + 1), at(i + columns)];
      const from = Math.max(0, Math.floor(Math.min(a, b, d, e)) + 1);
      const to = Math.min(count - 1, Math.floor(Math.max(a, b, d, e)));
      for (let level = from; level <= to; level++) {
        const [ia, ib, id, ie] = [a >= level, b >= level, d >= level, e >= level];
        const top = ia !== ib ? node(i * 2, level) : -1;
        const right = ib !== id ? node((i + 1) * 2 + 1, level) : -1;
        const bottom = ie !== id ? node((i + columns) * 2, level) : -1;
        const left = ia !== ie ? node(i * 2 + 1, level) : -1;
        if (top >= 0 && right >= 0 && bottom >= 0 && left >= 0) {
          // A saddle: the middle decides which corners belong together.
          const middle = (a + b + d + e) / 4 >= level;
          if (middle === ia) {
            join(top, right);
            join(bottom, left);
          } else {
            join(top, left);
            join(bottom, right);
          }
          continue;
        }
        const ends = [top, right, bottom, left].filter((n) => n >= 0);
        if (ends.length === 2) join(ends[0] as number, ends[1] as number);
      }
    }
  }

  const seen = new Uint8Array(xs.length);
  const lines: Isoline[] = [];
  const follow = (start: number, closed: boolean) => {
    const xy: number[] = [];
    let previous = -1;
    let current = start;
    while (current !== -1 && !seen[current]) {
      seen[current] = 1;
      xy.push(xs[current] as number, ys[current] as number);
      const onward: number =
        next[current] === previous ? (back[current] as number) : (next[current] as number);
      previous = current;
      current = onward;
    }
    if (closed && xy.length > 2) xy.push(xy[0] as number, xy[1] as number);
    if (xy.length >= 4) {
      lines.push({ level: levels[start] as number, closed, xy: Float32Array.from(xy) });
    }
  };
  // Lines that reach the border first, then the loops that are left.
  for (let i = 0; i < xs.length; i++) if (!seen[i] && back[i] === -1) follow(i, false);
  for (let i = 0; i < xs.length; i++) if (!seen[i]) follow(i, true);
  return lines;
}

/** Takes the grid's steps out of a line. Ends stay where they are. */
export function relax({ xy, closed }: Isoline, passes: number): Float32Array {
  const count = xy.length / 2;
  let from = xy;
  for (let pass = 0; pass < passes; pass++) {
    const to = Float32Array.from(from);
    for (let i = 0; i < count; i++) {
      const end = i === 0 || i === count - 1;
      if (end && !closed) continue;
      // The first and last point of a loop are the same one.
      const a = i === 0 ? count - 2 : i - 1;
      const b = i === count - 1 ? 1 : i + 1;
      for (const axis of [0, 1]) {
        to[i * 2 + axis] =
          (from[a * 2 + axis] as number) / 4 +
          (from[i * 2 + axis] as number) / 2 +
          (from[b * 2 + axis] as number) / 4;
      }
    }
    from = to;
  }
  return from;
}
