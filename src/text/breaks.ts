/** Where to break lines. Knows widths only, so nothing here has to set a line to try it. */

/** Width of the parts from one number up to another, as one line. */
export type WidthOf = (from: number, to: number) => number;

/**
 * The largest number up to `high` that fits, starting from a guess. `low` is
 * taken to fit. What fits has to be followed only by smaller numbers that fit too.
 */
export function furthest(
  guess: number,
  low: number,
  high: number,
  fits: (n: number) => boolean,
): number {
  let good = low;
  let bad = high + 1;
  let step = 1;
  let at = Math.min(high, Math.max(low, guess));
  while (bad - good > 1) {
    if (at > good && at < bad) {
      if (fits(at)) good = at;
      else bad = at;
    }
    // Away from the guess in growing steps until it lies between two answers, then by halves.
    const between = bad <= high && good > low;
    if (between) at = Math.floor((good + bad) / 2);
    else if (bad > high) at = Math.min(high, Math.max(good, guess) + step);
    else at = Math.max(low + 1, bad - step);
    step *= 2;
  }
  return good;
}

/** Fills one line after the other, and gives where each begins. `own` estimates one part alone. */
export function fill(
  count: number,
  width: WidthOf,
  own: (part: number) => number,
  room: number,
): number[] {
  const starts: number[] = [];
  for (let from = 0; from < count; ) {
    starts.push(from);
    let guess = from + 1;
    for (let sum = own(from); guess < count; guess++) {
      sum += own(guess);
      if (sum > room) break;
    }
    // One part always goes on a line, however wide it is.
    from = furthest(guess, from + 1, count, (to) => width(from, to) <= room);
  }
  return starts;
}

/**
 * For one line, two lines and so on: where to break so that the widest line is
 * as narrow as possible. The earliest break wins a tie. Tries every run of
 * parts, so it is meant for a few dozen of them. Lines other than the last
 * keep to the room, if there is any.
 */
export function* narrowest(
  count: number,
  most: number,
  width: WidthOf,
  room = Number.POSITIVE_INFINITY,
): Generator<number[]> {
  const known = new Map<number, number>();
  const widthOf = (from: number, to: number) => {
    const key = from * (count + 1) + to;
    let found = known.get(key);
    if (found === undefined) {
      found = width(from, to);
      known.set(key, found);
    }
    return found;
  };
  // row[i]: narrowest way to set the parts from i on in the present number of lines.
  let row = Array.from({ length: count }, (_, i) => ({ width: widthOf(i, count), starts: [i] }));
  yield row[0]?.starts ?? [];
  for (let lines = 2; lines <= Math.min(most, count); lines++) {
    row = row.map((_, i) => {
      let best = { width: Number.POSITIVE_INFINITY, starts: [i] };
      for (let cut = i + 1; cut <= count - lines + 1; cut++) {
        const first = widthOf(i, cut);
        const rest = row[cut] as { width: number; starts: number[] };
        const widest = Math.max(first, rest.width);
        if (first <= room && widest < best.width) {
          best = { width: widest, starts: [i, ...rest.starts] };
        }
      }
      return best;
    });
    yield row[0]?.starts ?? [];
  }
}

/** The same for a long text, from the widths of its words alone: quick for thousands of them. */
export function* narrowestOfMany(
  widths: readonly number[],
  gap: number,
  most: number,
): Generator<{ starts: number[]; width: number }> {
  const count = widths.length;
  /** Fills lines up to a limit, but leaves a word for each line still to come. */
  const within = (limit: number, lines: number): number[] | null => {
    const starts = [0];
    let used = widths[0] as number;
    for (let i = 1; i < count; i++) {
      const next = used + gap + (widths[i] as number);
      if (next > limit || count - i <= lines - starts.length) {
        starts.push(i);
        if (starts.length > lines) return null;
        used = widths[i] as number;
      } else used = next;
    }
    return starts;
  };
  const longest = widths.reduce((a, b) => Math.max(a, b), 0);
  let above = widths.reduce((sum, width) => sum + Math.max(0, width + gap), longest);
  let starts = [0];
  for (let lines = 1; lines <= Math.min(most, count); lines++) {
    let below = longest;
    starts = within(above, lines) ?? starts;
    for (let i = 0; i < 30 && above - below > longest * 1e-4; i++) {
      const middle = (above + below) / 2;
      const found = within(middle, lines);
      if (found) [starts, above] = [found, middle];
      else below = middle;
    }
    yield { starts, width: above };
  }
}
