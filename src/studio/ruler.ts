/** How wide a ruler is, in pixels. */
export const RULER = 20;

export interface Tick {
  /** In the unit of the ruler. */
  at: number;
  /** Only the long ones have a number. */
  long: boolean;
}

/** Room that a number needs, in pixels. */
const APART = 56;
const LEAST = 5;

/**
 * Marks of a ruler between two places. `scale` is pixels to a unit. Numbers go
 * by 1, 2 and 5, and by halves below an inch, so every one of them is short.
 */
export function ticksOf(from: number, to: number, scale: number, halves = false): Tick[] {
  if (!(scale > 0) || !(to > from)) return [];
  const [step, parts] = stepOf(APART / scale, halves);
  const small = [parts, parts === 10 ? 5 : 2, 1].find((n) => (step / n) * scale >= LEAST) ?? 1;
  const first = Math.floor((from / step) * small);
  const last = Math.ceil((to / step) * small);
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const n = first + i;
    // Worked out from whole numbers, so that nothing adds up to 0.30000000000000004.
    return { at: Number(((n / small) * step).toFixed(6)) + 0, long: n % small === 0 };
  });
}

/** The smallest round step that is no less than `least`, and in how many parts it is cut. */
function stepOf(least: number, halves: boolean): readonly [number, number] {
  if (halves && least <= 1) {
    let step = 1;
    while (step / 2 >= least && step > 1 / 16) step /= 2;
    return [step, 4];
  }
  const ten = 10 ** Math.floor(Math.log10(least) + 1e-9);
  for (const [by, parts] of [
    [1, 10],
    [2, 4],
    [5, 5],
  ] as const) {
    if (ten * by >= least * (1 - 1e-9)) return [ten * by, parts];
  }
  return [ten * 10, 10];
}
