import { CAP_HEIGHT, type Matrix, type PosterNode } from './model.ts';
import type { Line, Typesetter } from './typesetter.ts';

const LEADING = 0.88;
const TRACKING = -0.012;

export interface TitleBox {
  width: number;
  /** Height from the cap line of the first line to the last baseline. */
  height: number;
  maxLines: number;
}

export interface FittedTitle {
  size: number;
  lines: { line: Line /** Baseline, measured down from the first cap line. */; baseline: number }[];
  /** First cap line to last baseline. */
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
  let best: { size: number; lines: string[] } | null = null;
  for (let count = 1; count <= Math.min(box.maxLines, words.length); count++) {
    const lines = balance(words, count, measure);
    const widest = Math.max(...lines.map(measure));
    const size = Math.min(
      box.width / widest,
      box.height / (CAP_HEIGHT.display + (count - 1) * LEADING),
    );
    if (!best || size > best.size) best = { size, lines };
  }
  if (!best) return null;

  const { size, lines } = best;
  return {
    size,
    height: size * (CAP_HEIGHT.display + (lines.length - 1) * LEADING),
    lines: lines.map((text, i) => ({
      line: type.line(text, 'display', size, TRACKING),
      baseline: size * (CAP_HEIGHT.display + i * LEADING),
    })),
  };
}

/** Places a fitted title. `origin` maps the box's top left corner to the poster. */
export function placeTitle(fitted: FittedTitle, origin: Matrix, fill: string): PosterNode[] {
  const [a, b, c, d, e, f] = origin;
  return fitted.lines.map(({ line, baseline }) => {
    const x = -line.bearing;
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
