import { CAP_HEIGHT, type Matrix, type PosterNode } from './model.ts';
import type { Line, Typesetter } from './typesetter.ts';

/** Baseline to baseline, as a share of the size. Opens up when ink would touch. */
const LEADING = 0.88;
const CLEARANCE = 0.03;
const TRACKING = -0.012;

export interface TitleBox {
  width: number;
  /** Room from the top of the first line's ink to the last baseline. */
  height: number;
  /** Room below the last baseline for descenders. */
  depth: number;
  maxLines: number;
}

export interface FittedTitle {
  size: number;
  /** Baselines are measured down from the top of the first line. */
  lines: { line: Line; left: number; baseline: number }[];
  /** Top of the first line to the last baseline. */
  height: number;
}

/** Finds the line count and breaks that let the title print largest in the box. */
export function fitTitle(type: Typesetter, title: string, box: TitleBox): FittedTitle | null {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;

  const widths = new Map<string, number>();
  const measure = (text: string) => {
    const known = widths.get(text);
    if (known !== undefined) return known;
    const width = type.line(text, 'display', 1000, TRACKING).width / 1000;
    widths.set(text, width);
    return width;
  };
  let best: { size: number; lines: string[]; baselines: number[] } | null = null;
  for (let count = 1; count <= Math.min(box.maxLines, words.length); count++) {
    const lines = balance(words, count, measure);
    const inks = lines.map((text) => type.line(text, 'display', 1, TRACKING).ink());
    const baselines: number[] = [];
    inks.forEach((ink, i) => {
      const above = inks[i - 1];
      const ascent = Math.max(CAP_HEIGHT.display, ink.ascent);
      baselines.push(
        above
          ? (baselines[i - 1] ?? 0) + Math.max(LEADING, above.descent + ascent + CLEARANCE)
          : ascent,
      );
    });
    const size = Math.min(
      box.width / Math.max(...lines.map(measure)),
      box.height / (baselines.at(-1) ?? 1),
      box.depth / Math.max(inks.at(-1)?.descent ?? 0, 1e-6),
    );
    if (!best || size > best.size) best = { size, lines, baselines };
  }
  if (!best) return null;

  const { size, lines, baselines } = best;
  return {
    size,
    height: size * (baselines.at(-1) ?? 0),
    lines: lines.map((text, i) => {
      const line = type.line(text, 'display', size, TRACKING);
      return { line, left: line.ink().left, baseline: size * (baselines[i] ?? 0) };
    }),
  };
}

/** Places a fitted title. `origin` maps the box's top left corner to the poster. */
export function placeTitle(fitted: FittedTitle, origin: Matrix, fill: string): PosterNode[] {
  const [a, b, c, d, e, f] = origin;
  return fitted.lines.map(({ line, left, baseline }) => {
    const x = -left;
    return line.place([a, b, c, d, a * x + c * baseline + e, b * x + d * baseline + f], fill);
  });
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
