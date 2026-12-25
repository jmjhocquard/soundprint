import { FACES, type Face, type Matrix, type SheetNode } from './model.ts';
import type { Line, Typesetter } from './typesetter.ts';

const CLEARANCE = 0.035;
/** Longer words may be broken, or one long file name would shrink the whole title. */
const LONG_WORD = 13;

export interface TitleBox {
  width: number;
  /** Room from the top of the first line's ink to the bottom of the last line's. */
  height: number;
  maxLines: number;
}

export interface FittedTitle {
  size: number;
  width: number;
  /** Baselines are measured down from the top of the first line. */
  lines: { line: Line; left: number; baseline: number }[];
  /** Top of the first line to the last baseline. */
  height: number;
  /** Below the last baseline. */
  depth: number;
}

/** Finds the line count and breaks that let the title print largest in the box. */
export function fitTitle(
  type: Typesetter,
  title: string,
  face: Face,
  box: TitleBox,
  share = 1,
): FittedTitle | null {
  const { cap, tracking, leading } = FACES[face];
  const whole = title.trim().split(/\s+/).filter(Boolean);
  if (whole.length === 0) return null;

  const widths = new Map<string, number>();
  const measure = (text: string) => {
    let width = widths.get(text);
    if (width === undefined) {
      width = type.line(text, face, 1000, tracking).width / 1000;
      widths.set(text, width);
    }
    return width;
  };
  let best: { size: number; lines: string[]; baselines: number[]; depth: number } | null = null;
  const attempts = [whole, whole.flatMap(breakWord)];
  for (const [attempt, words] of attempts.entries()) {
    if (attempt === 1 && words.length === whole.length) break;
    for (let count = 1; count <= Math.min(box.maxLines, words.length); count++) {
      const lines = balance(words, count, measure);
      const inks = lines.map((text) => type.line(text, face, 1, tracking).ink());
      const baselines: number[] = [];
      inks.forEach((ink, i) => {
        const above = inks[i - 1];
        const ascent = Math.max(cap, ink.ascent);
        baselines.push(
          above
            ? (baselines[i - 1] ?? 0) + Math.max(leading, above.descent + ascent + CLEARANCE)
            : ascent,
        );
      });
      const depth = Math.max(0, inks.at(-1)?.descent ?? 0);
      const size = Math.min(
        box.width / Math.max(...lines.map(measure)),
        box.height / ((baselines.at(-1) ?? 1) + depth),
      );
      // A broken word has to earn its break.
      if (!best || size > best.size * (attempt === 1 ? 1.35 : 1.04)) {
        best = { size, lines, baselines, depth };
      }
    }
  }
  if (!best) return null;

  const size = best.size * share;
  const lines = best.lines.map((text, i) => {
    const line = type.line(text, face, size, tracking);
    return { line, left: line.ink().left, baseline: size * (best.baselines[i] ?? 0) };
  });
  return {
    size,
    lines,
    width: Math.max(...lines.map(({ line }) => line.width)),
    height: size * (best.baselines.at(-1) ?? 0),
    depth: size * best.depth,
  };
}

/** Places a fitted title. `origin` maps the box's top left corner to the sheet. */
export function placeTitle(fitted: FittedTitle, origin: Matrix, fill: string): SheetNode[] {
  const [a, b, c, d, e, f] = origin;
  return fitted.lines.map(({ line, left, baseline }) => {
    const x = -left;
    return line.place([a, b, c, d, a * x + c * baseline + e, b * x + d * baseline + f], fill);
  });
}

function breakWord(word: string): string[] {
  const parts = Array.from(new Intl.Segmenter().segment(word), ({ segment }) => segment);
  if (parts.length < LONG_WORD) return [word];
  // Prefer a break the word already has, such as after a hyphen.
  const middle = parts.length / 2;
  let cut = Math.ceil(middle);
  let nearest = parts.length / 4;
  parts.forEach((part, i) => {
    if (/[-_./]/.test(part) && Math.abs(i + 1 - middle) < nearest) {
      nearest = Math.abs(i + 1 - middle);
      cut = i + 1;
    }
  });
  const [first, rest] = [parts.slice(0, cut).join(''), parts.slice(cut).join('')];
  return [/[-_./]$/.test(first) ? first : `${first}-`, rest];
}

/** Splits words into `count` lines so the widest line is as narrow as possible. */
function balance(
  words: readonly string[],
  count: number,
  measure: (text: string) => number,
): string[] {
  if (count === 1) return [words.join(' ')];
  let best: string[] = [];
  let bestWidth = Number.POSITIVE_INFINITY;
  for (let cut = 1; cut <= words.length - count + 1; cut++) {
    const lines = [words.slice(0, cut).join(' '), ...balance(words.slice(cut), count - 1, measure)];
    const width = Math.max(...lines.map(measure));
    if (width < bestWidth) {
      bestWidth = width;
      best = lines;
    }
  }
  return best;
}
