import type { Curve, Sizing, TextStyle } from '../doc/types.ts';
import type { Cut } from './engine.ts';
import { pointsOf } from './path.ts';
import {
  joined,
  type Piece,
  type PlacedGlyph,
  pieces,
  type Shaped,
  shapeLine,
  splitGraphemes,
} from './shape.ts';

/** Finds the open fonts for a style: the chosen one, then stand-ins for what it lacks. */
export interface Typefaces {
  cuts(style: Pick<TextStyle, 'font' | 'italic' | 'axes'>): readonly Cut[];
  /** Corrections to what a font says about itself. */
  notes?(font: string): { cap?: number; loose?: RegExp } | undefined;
}

export interface TextRequest {
  text: string;
  style: TextStyle;
  sizing: Sizing;
  /** Of the box, in millimetres. */
  width: number;
  height: number;
  curve?: Curve | undefined;
}

export interface BlockLine {
  text: string;
  /** Left end of the baseline, in millimetres from the top left of the box. */
  x: number;
  y: number;
  width: number;
  glyphs: readonly PlacedGlyph[];
}

export interface TextBlock {
  /** Type size that was used, in millimetres. */
  size: number;
  /** Of the text: widest line, and from the top of the first line to the last baseline. */
  width: number;
  height: number;
  /** Below the last baseline. */
  depth: number;
  lines: readonly BlockLine[];
  /** Words were left out, or reach outside the box. */
  overflows: boolean;
  missing: string;
  /** The first line runs from right to left. */
  rtl: boolean;
  curve?: Curve | undefined;
  /** The box the lines were placed in. */
  box: { width: number; height: number };
}

const CLEARANCE = 0.035;
/** Longer words may be broken when fitting, or one long file name would shrink the whole title. */
const LONG_WORD = 13;

export function applyCase(text: string, mode: TextStyle['case']): string {
  if (mode === 'upper') return text.toLocaleUpperCase('en');
  if (mode === 'lower') return text.toLocaleLowerCase('en');
  if (mode === 'title') {
    return text.replace(/(^|[\s(\-\u201c\u2018"])(\p{Ll})/gu, (_, before, letter) => {
      return before + letter.toLocaleUpperCase('en');
    });
  }
  return text;
}

class Setter {
  readonly cuts: readonly Cut[];
  readonly style: TextStyle;
  readonly #loose: RegExp | undefined;
  readonly #cap: number;
  readonly #lines = new Map<string, Shaped>();

  constructor(style: TextStyle, faces: Typefaces) {
    this.style = style;
    this.cuts = faces.cuts(style);
    const notes = faces.notes?.(style.font);
    this.#loose = notes?.loose;
    this.#cap = notes?.cap ?? this.cuts[0]?.metrics.cap ?? 0.7;
  }

  get cap(): number {
    return this.#cap;
  }

  line(text: string): Shaped {
    let line = this.#lines.get(text);
    if (!line) {
      const { tracking, features } = this.style;
      line = shapeLine(text, this.cuts, { tracking, features, loose: this.#loose });
      this.#lines.set(text, line);
    }
    return line;
  }
}

/** Sets a text in its box. The same request always gives the same block. */
export function layOutText(request: TextRequest, faces: Typefaces): TextBlock {
  const setter = new Setter(request.style, faces);
  const text = applyCase(request.text.normalize('NFC'), request.style.case);
  const box = { width: request.width, height: request.height };
  if (setter.cuts.length === 0 || !text.trim()) {
    const { size } = request.style;
    const nothing = { width: 0, height: 0, depth: 0, lines: [], overflows: false, missing: '' };
    return { ...nothing, size, rtl: false, box };
  }
  if (request.sizing.mode === 'fit' && !request.curve) {
    return fitted(setter, text, box, request.sizing);
  }
  return flowed(setter, text, request, box);
}

/** How far ink reaches from the start of a baseline, in ems. y is up. */
export function inkOf(glyphs: readonly PlacedGlyph[]) {
  let [left, right, top, bottom] = [Infinity, -Infinity, -Infinity, Infinity];
  for (const { cut, id, x, y } of glyphs) {
    const outline = cut.outline(id);
    for (let i = 0; i < outline.length; ) {
      const points = pointsOf(outline[i++] as number);
      for (let p = 0; p < points; p++) {
        const px = x + (outline[i++] as number) / cut.upem;
        const py = (outline[i++] as number) / cut.upem - y;
        if (px < left) left = px;
        if (px > right) right = px;
        if (py > top) top = py;
        if (py < bottom) bottom = py;
      }
    }
  }
  if (left > right) return { left: 0, right: 0, ascent: 0, descent: 0 };
  return { left, right, ascent: Math.max(0, top), descent: Math.max(0, -bottom) };
}

/** Finds the line count and breaks that let the text print largest in its box. */
function fitted(
  setter: Setter,
  text: string,
  box: { width: number; height: number },
  { lines: most, exact }: { lines: number; exact?: boolean | undefined },
): TextBlock {
  const { cap, style } = setter;
  const typed = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const measure = (line: string) => setter.line(line).width;
  let best = { size: 0, lines: [] as string[], baselines: [] as number[], depth: 0 };
  const consider = (lines: string[], edge: number) => {
    const inks = lines.map((line) => inkOf(setter.line(line).glyphs));
    const baselines: number[] = [];
    inks.forEach((ink, i) => {
      const above = inks[i - 1];
      const ascent = Math.max(cap, ink.ascent);
      baselines.push(
        above
          ? (baselines[i - 1] as number) +
              Math.max(style.leading, above.descent + ascent + CLEARANCE)
          : ascent,
      );
    });
    const depth = inks.at(-1)?.descent ?? 0;
    const size = Math.min(
      box.width / Math.max(...lines.map(measure), 1e-6),
      box.height / ((baselines.at(-1) as number) + depth),
    );
    if (size > best.size * edge) best = { size, lines, baselines, depth };
  };
  if (typed.length > 1) consider(typed, 1);
  else {
    const whole = (typed[0] ?? '').split(/\s+/).filter(Boolean);
    const broken = whole.flatMap(breakWord);
    for (const [attempt, words] of [whole, broken].entries()) {
      if (attempt === 1 && words.length === whole.length) break;
      const last = Math.min(Math.max(1, most), words.length);
      for (let count = exact ? last : 1; count <= last; count++) {
        // Another line has to be worth it, and a broken word even more so.
        consider(balance(words, count, measure), attempt === 1 ? 1.35 : 1.04);
      }
    }
  }
  const { size, lines, baselines, depth } = best;
  const placed = lines.map((line, i) => {
    const { glyphs, width } = setter.line(line);
    const ink = inkOf(glyphs);
    // Large type is lined up by what is seen, not by the blank beside the first letter.
    const x =
      style.align === 'end'
        ? box.width - ink.right * size
        : style.align === 'centre'
          ? (box.width - (ink.left + ink.right) * size) / 2
          : -ink.left * size;
    return { text: line, x, y: (baselines[i] as number) * size, width: width * size, glyphs };
  });
  return {
    size,
    lines: placed,
    width: Math.max(...placed.map(({ width }) => width)),
    height: (baselines.at(-1) as number) * size,
    depth: depth * size,
    overflows: false,
    missing: missingIn(setter, lines),
    rtl: setter.line(lines[0] ?? '').rtl,
    box,
  };
}

const missingIn = (setter: Setter, lines: readonly string[]) =>
  lines.map((line) => setter.line(line).missing).join('');

function breakWord(word: string): string[] {
  const parts = splitGraphemes(word);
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
  // best[k][i]: narrowest way to set the words from i on in k lines. Earliest cut wins a tie.
  const n = words.length;
  const widthOf = (from: number, to: number) => measure(words.slice(from, to).join(' '));
  let row = Array.from({ length: n }, (_, i) => ({ width: widthOf(i, n), cuts: [i] }));
  for (let k = 2; k <= count; k++) {
    row = row.map((_, i) => {
      let best = { width: Number.POSITIVE_INFINITY, cuts: [i] };
      for (let cut = i + 1; cut <= n - k + 1; cut++) {
        const rest = row[cut] as { width: number; cuts: number[] };
        const width = Math.max(widthOf(i, cut), rest.width);
        if (width < best.width) best = { width, cuts: [i, ...rest.cuts] };
      }
      return best;
    });
  }
  const { cuts } = row[0] as { cuts: number[] };
  return cuts.map((from, i) => words.slice(from, cuts[i + 1] ?? n).join(' '));
}

interface Broken {
  text: string;
  /** Last line of its paragraph. */
  last: boolean;
  /** First line of a paragraph other than the first. */
  opens: boolean;
}

function flowed(
  setter: Setter,
  text: string,
  { style, sizing, curve }: TextRequest,
  box: { width: number; height: number },
): TextBlock {
  const { size } = style;
  const wraps = sizing.mode === 'width' || sizing.mode === 'box';
  const room = wraps ? box.width / size : Number.POSITIVE_INFINITY;
  const most = sizing.mode === 'width' ? (sizing.lines ?? 0) : 0;
  const even = sizing.mode === 'width' && sizing.even === true;

  let lines: Broken[] = text.split('\n').flatMap((paragraph, i) => {
    // One line alone is cut to its last letter, not to its last whole word.
    const whole = curve || !wraps || most === 1;
    const broken = whole ? [paragraph] : wrap(setter, paragraph, room, even, most);
    return broken.map((line, n) => ({
      text: line,
      last: n === broken.length - 1,
      opens: n === 0 && i > 0,
    }));
  });
  let overflows = false;
  const stepAt = (line: Broken, i: number) =>
    i === 0 ? 0 : style.leading + (line.opens ? style.paragraph : 0);
  if (most > 0 && lines.length > most) {
    lines = lines.slice(0, most);
    overflows = true;
  }
  if (sizing.mode === 'box' && sizing.overflow === 'cut') {
    let used = setter.cap;
    const fits = lines.findIndex((line, i) => {
      used += stepAt(line, i);
      return used * size > box.height + 1e-6;
    });
    if (fits >= 0) {
      lines = lines.slice(0, Math.max(1, fits));
      overflows = true;
    }
  }
  if (wraps) {
    lines = lines.map((line, i) => {
      const cutShort = overflows && i === lines.length - 1;
      if (!cutShort && setter.line(line.text.replace(/\t/g, ' ')).width <= room + 1e-9) return line;
      overflows = true;
      // Only a single word that is wider than the box gets here uncut.
      if (sizing.mode === 'box' && sizing.overflow === 'show') return line;
      return { ...line, text: shorten(setter, line.text, room, cutShort) };
    });
  }

  const tops: number[] = [];
  lines.forEach((line, i) => {
    tops.push(i === 0 ? setter.cap : (tops[i - 1] as number) + stepAt(line, i));
  });
  const height = (tops.at(-1) as number) * size;
  const natural = Math.max(
    ...lines.map((line) => setter.line(line.text.replace(/\t/g, ' ')).width),
  );
  const width = sizing.mode === 'natural' && !curve ? natural * size : box.width;
  let shift = 0;
  if (sizing.mode === 'box') {
    if (sizing.down === 'centre') shift = (box.height - height) / 2;
    else if (sizing.down === 'end') shift = box.height - height;
    if (height > box.height + 1e-6 || natural > room + 1e-9) overflows = true;
  }
  const placed = lines.flatMap((line, i) =>
    placeLine(setter, line, width, (tops[i] as number) * size + shift),
  );
  const depth = lines.length ? inkOf(setter.line((lines.at(-1) as Broken).text).glyphs).descent : 0;
  return {
    size,
    lines: placed,
    width: natural * size,
    height,
    depth: depth * size,
    overflows,
    missing: missingIn(
      setter,
      lines.flatMap(({ text: line }) => line.split('\t')),
    ),
    rtl: setter.line(lines[0]?.text ?? '').rtl,
    curve,
    box: sizing.mode === 'natural' && !curve ? { width: natural * size, height } : box,
  };
}

/** A tab spreads the parts of a line over its width: the first to one edge, the last to the other. */
function placeLine(setter: Setter, line: Broken, width: number, y: number): BlockLine[] {
  const { size, align } = setter.style;
  const parts = line.text.split('\t').filter((part, i, all) => part || all.length === 1 || i === 0);
  if (parts.length > 1) {
    const shaped = parts.map((part) => setter.line(part));
    const used = shaped.reduce((sum, part) => sum + part.width * size, 0);
    const gap = Math.max(size * 0.5, (width - used) / (parts.length - 1));
    let x = 0;
    return shaped.map((part) => {
      const at = x;
      x += part.width * size + gap;
      return { text: part.text, x: at, y, width: part.width * size, glyphs: part.glyphs };
    });
  }
  const shaped = setter.line(line.text);
  const own = shaped.width * size;
  if (align === 'justify' && !line.last && own < width) {
    const spaces = shaped.glyphs.filter(({ cluster }) =>
      /\s/.test(line.text[cluster] ?? ''),
    ).length;
    if (spaces > 0) {
      const extra = (width - own) / size / spaces;
      let added = 0;
      const glyphs = shaped.glyphs.map((glyph) => {
        const moved = { ...glyph, x: glyph.x + added };
        if (/\s/.test(line.text[glyph.cluster] ?? '')) added += extra;
        return moved;
      });
      return [{ text: line.text, x: 0, y, width, glyphs }];
    }
  }
  // Start and end follow the direction of the writing.
  const side = align === 'centre' ? 0.5 : (align === 'end') !== shaped.rtl ? 1 : 0;
  return [{ text: line.text, x: (width - own) * side, y, width: own, glyphs: shaped.glyphs }];
}

function wrap(
  setter: Setter,
  paragraph: string,
  room: number,
  even: boolean,
  most: number,
): string[] {
  // Parts held apart by tabs belong on one line.
  if (paragraph.includes('\t')) return [paragraph];
  const measure = (text: string) => setter.line(text).width;
  if (measure(paragraph) <= room) return [paragraph];
  const parts = pieces(paragraph).flatMap((piece) => splitWide(piece, room, measure, even));
  const lines: Piece[][] = [];
  let line: Piece[] = [];
  for (const piece of parts) {
    if (line.length && measure(joined([...line, piece])) > room) {
      lines.push(line);
      line = [];
    }
    line.push(piece);
  }
  if (line.length) lines.push(line);
  if (!even || parts.length > 60) return lines.map(joined);
  const count = most > 0 ? Math.min(most, lines.length) : lines.length;
  return evenly(parts, count, room, measure);
}

/** A word wider than the line is broken anywhere, or it would run out of the box. */
function splitWide(
  piece: Piece,
  room: number,
  measure: (text: string) => number,
  even: boolean,
): Piece[] {
  if (even || measure(piece.text) <= room) return [piece];
  const out: Piece[] = [];
  let part = '';
  for (const char of splitGraphemes(piece.text)) {
    if (part && measure(part + char) > room) {
      out.push({ text: part, glue: '', hyphen: '' });
      part = '';
    }
    part += char;
  }
  return [...out, { ...piece, text: part }];
}

/** The most even break into `count` lines, among those where every line but the last fits. */
function evenly(
  parts: readonly Piece[],
  count: number,
  room: number,
  measure: (text: string) => number,
): string[] {
  const n = parts.length;
  const setLine = (from: number, to: number) => joined(parts.slice(from, to));
  let row = Array.from({ length: n }, (_, i) => ({ width: measure(setLine(i, n)), cuts: [i] }));
  for (let k = 2; k <= Math.min(count, n); k++) {
    row = row.map((_, i) => {
      let best = { width: Number.POSITIVE_INFINITY, cuts: [i] };
      for (let cut = i + 1; cut <= n - k + 1; cut++) {
        const first = measure(setLine(i, cut));
        const rest = row[cut] as { width: number; cuts: number[] };
        const width = Math.max(first, rest.width);
        if (first <= room && width < best.width) best = { width, cuts: [i, ...rest.cuts] };
      }
      return best;
    });
  }
  const { cuts } = row[0] as { cuts: number[] };
  return cuts.map((from, i) => setLine(from, cuts[i + 1] ?? n));
}

/** Cuts a line to its width with an ellipsis. */
function shorten(setter: Setter, text: string, room: number, always: boolean): string {
  if (!always && setter.line(text).width <= room) return text;
  const parts = splitGraphemes(text);
  for (let keep = always ? parts.length : parts.length - 1; keep > 3; keep--) {
    const shown = `${parts.slice(0, keep).join('').trimEnd()}\u2026`;
    if (setter.line(shown).width <= room) return shown;
  }
  return `${parts.slice(0, 3).join('')}\u2026`;
}
