import type { Curve, Sizing, TextStyle } from '../doc/types.ts';
import { fill, furthest, narrowest, narrowestOfMany } from './breaks.ts';
import type { Cut } from './engine.ts';
import { pointsOf } from './path.ts';
import {
  isDense,
  joined,
  type Piece,
  type PlacedGlyph,
  pieces,
  runsOn,
  type Shaped,
  shapeLine,
  splitGraphemes,
} from './shape.ts';

/** Finds the open fonts for a style: the chosen one, then stand-ins for what it lacks of a text. */
export interface Typefaces {
  /** None while one of them is on its way. */
  cuts(style: Pick<TextStyle, 'font' | 'italic' | 'axes'>, text?: string): readonly Cut[];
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
  /** Somebody typed a line break before it. Other lines begin where there was no more room. */
  opens?: true;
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

/** Between two words, in ems, where no line has a space to measure. */
const SPACE = 0.3;

/**
 * How wide the words are when only typed breaks are left, as on a curve. In
 * units of their size.
 */
export function unbrokenWidth({ lines, size }: TextBlock): number {
  const space = lines.flatMap(({ text, glyphs }) =>
    glyphs.filter(({ cluster }) => text[cluster] === ' ').map(({ advance }) => advance),
  )[0];
  let [most, run] = [0, 0];
  lines.forEach(({ width, opens }, i) => {
    run = i === 0 || opens ? width / size : run + (space ?? SPACE) + width / size;
    most = Math.max(most, run);
  });
  return most;
}

const CLEARANCE = 0.035;
/** Longer words may be broken when fitting, or one long file name would shrink the whole title. */
const LONG_WORD = 13;
/** The same for writing without spaces, whose characters are wide and may be parted almost anywhere. */
const LONG_DENSE = 6;
const MOST_PARTS = 24;
/** Broken without a sign. */
const UNHYPHENATED = /[-_./\p{Script=Hangul}\p{Script=Hebrew}]$/u;
/** Up to here every way to break a text is tried with its real widths. */
const FEW = { words: 40, letters: 600 };
const FEW_TO_EVEN = { words: 60, letters: 1200 };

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
  readonly #widths = new Map<string, number>();

  constructor(style: TextStyle, faces: Typefaces, text: string) {
    this.style = style;
    this.cuts = faces.cuts(style, text);
    const notes = faces.notes?.(style.font);
    this.#loose = notes?.loose;
    this.#cap = notes?.cap ?? this.cuts[0]?.metrics.cap ?? 0.7;
  }

  get cap(): number {
    return this.#cap;
  }

  /** A line that will be shown. All of it is remembered, so lines on trial use `width`. */
  line(text: string): Shaped {
    let line = this.#lines.get(text);
    if (!line) {
      line = this.#shape(text);
      this.#lines.set(text, line);
    }
    return line;
  }

  readonly width = (text: string): number => {
    const known = this.#lines.get(text)?.width ?? this.#widths.get(text);
    if (known !== undefined) return known;
    const { width } = this.#shape(text);
    if (text.length < 100) this.#widths.set(text, width);
    return width;
  };

  #shape(text: string): Shaped {
    const { tracking, features } = this.style;
    return shapeLine(text, this.cuts, { tracking, features, loose: this.#loose });
  }
}

/** Whether words cannot be set yet, because one of their fonts is not there. */
export const unset = (text: string, style: TextStyle, faces: Typefaces): boolean =>
  text.trim() !== '' && faces.cuts(style, printed(text, style)).length === 0;

/** The letters that are printed of a text. */
const printed = (text: string, style: TextStyle) => applyCase(text.normalize('NFC'), style.case);

/** Sets a text in its box. The same request always gives the same block. */
export function layOutText(request: TextRequest, faces: Typefaces): TextBlock {
  const text = printed(request.text, request.style);
  const setter = new Setter(request.style, faces, text);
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

/** How short the last line of a title is, beside its longest, to look forgotten. */
const ALONE = 0.35;

/** Finds the line count and breaks that let the text print largest in its box. */
function fitted(
  setter: Setter,
  text: string,
  box: { width: number; height: number },
  { lines: most, exact, even = false, careful = false }: Extract<Sizing, { mode: 'fit' }>,
): TextBlock {
  const { cap, style } = setter;
  const typed = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  let best = { size: 0, worth: 0, lines: [] as string[], baselines: [] as number[], depth: 0 };
  const consider = (lines: string[], edge: number) => {
    const inks = lines.map((line) => inkOf(setter.line(line).glyphs));
    const ascents = inks.map(({ ascent }) => Math.max(cap, ascent));
    // From the line above to this one.
    let steps = inks.map((_, i) => {
      const above = inks[i - 1];
      return above
        ? Math.max(style.leading, above.descent + (ascents[i] as number) + CLEARANCE)
        : (ascents[0] as number);
    });
    if (even) {
      const widest = Math.max(...steps.slice(1), 0);
      steps = steps.map((step, i) => (i === 0 ? step : widest));
    }
    const baselines: number[] = [];
    for (const step of steps) baselines.push((baselines.at(-1) ?? 0) + step);
    const depth = inks.at(-1)?.descent ?? 0;
    const widths = lines.map((line) => setter.line(line).width);
    const longest = Math.max(...widths, 1e-6);
    const size = Math.min(box.width / longest, box.height / ((baselines.at(-1) as number) + depth));
    // A short word left alone on the last line looks forgotten.
    const alone = even && lines.length > 1 && (widths.at(-1) as number) < longest * ALONE;
    const worth = alone ? size * 0.9 : size;
    if (worth > best.worth * edge) best = { size, worth, lines, baselines, depth };
  };
  if (typed.length > 1) consider(typed, 1);
  else {
    const whole = (typed[0] ?? '').split(/\s+/).filter(Boolean).map(asWord);
    const broken = whole.flatMap((word) => (careful ? breakInScript(word) : breakWord(word)));
    const attempts = broken.length === whole.length ? [whole] : [whole, broken];
    // Another line has to be worth it, and a broken word even more so.
    const edges = [even ? 1.12 : 1.04, 1.35];
    if (broken.length <= FEW.words && text.length <= FEW.letters) {
      for (const [attempt, words] of attempts.entries()) {
        const last = Math.min(Math.max(1, most), words.length);
        const width = (from: number, to: number) => setter.width(joined(words.slice(from, to)));
        let count = 0;
        for (const starts of narrowest(words.length, last, width)) {
          count++;
          if (!exact || count === last) consider(linesFrom(words, starts), edges[attempt] ?? 1);
        }
      }
    } else {
      consider(breakMany(setter, attempts, edges, box, most, exact === true), 1);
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
    return {
      ...{ text: line, x, y: (baselines[i] as number) * size, width: width * size, glyphs },
      ...(i > 0 && typed.length > 1 && { opens: true as const }),
    };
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

const asWord = (text: string): Piece => ({ text, glue: ' ', hyphen: '' });

/** The parts a long word may be broken into, where the lines would be too long without. */
function breakInScript(word: Piece): Piece[] {
  const { text } = word;
  if (isDense(text)) {
    const small = pieces(text);
    if (splitGraphemes(text).length < LONG_DENSE || small.length < 2) return [word];
    // Few enough parts that every way to break them can be tried.
    const each = Math.ceil(small.length / MOST_PARTS);
    const out = Array.from({ length: Math.ceil(small.length / each) }, (_, i) => ({
      text: joined(small.slice(i * each, (i + 1) * each)),
      glue: '',
      hyphen: '',
    }));
    return [...out.slice(0, -1), asWord((out.at(-1) as Piece).text)];
  }
  return runsOn(text) ? [word] : breakWord(word, UNHYPHENATED);
}

/** The same without a thought for the script. No sign is added after what `bare` finds. */
function breakWord({ text: word }: Piece, bare = /[-_./]$/): Piece[] {
  const parts = splitGraphemes(word);
  if (parts.length < LONG_WORD) return [asWord(word)];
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
  return [asWord(bare.test(first) ? first : `${first}-`), asWord(rest)];
}

const linesFrom = (words: readonly Piece[], starts: readonly number[]) =>
  starts.map((from, i) => joined(words.slice(from, starts[i + 1] ?? words.length)));

/** Breaks a long text for its box. Judges by the sizes of its words and sets no line to try it. */
function breakMany(
  setter: Setter,
  attempts: readonly (readonly Piece[])[],
  edges: readonly number[],
  box: { width: number; height: number },
  most: number,
  exact: boolean,
): string[] {
  const { cap, style } = setter;
  const gap = setter.width('n n') - 2 * setter.width('n');
  let best = { size: 0, lines: [] as string[] };
  for (const [attempt, words] of attempts.entries()) {
    let [ascent, descent] = [cap, 0];
    for (const word of new Set(words.map(({ text }) => text))) {
      const ink = inkOf(setter.line(word).glyphs);
      ascent = Math.max(ascent, ink.ascent);
      descent = Math.max(descent, ink.descent);
    }
    const step = Math.max(style.leading, ascent + descent + CLEARANCE);
    const last = Math.min(Math.max(1, most), words.length);
    let chosen: number[] | null = null;
    let count = 0;
    for (const { starts, width } of narrowestOfMany(
      words.map(({ text }) => setter.width(text)),
      gap,
      last,
    )) {
      count++;
      if (exact && count < last) continue;
      const size = Math.min(
        box.width / Math.max(width, 1e-6),
        box.height / (ascent + (count - 1) * step + descent),
      );
      if (size > best.size * (edges[attempt] ?? 1)) {
        chosen = starts;
        best = { ...best, size };
      }
    }
    if (chosen) best = { ...best, lines: linesFrom(words, chosen) };
  }
  return best.lines;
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
      if (!cutShort && setter.width(line.text.replace(/\t/g, ' ')) <= room + 1e-9) return line;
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
  const natural = Math.max(...lines.map((line) => setter.width(line.text.replace(/\t/g, ' '))));
  const width = sizing.mode === 'natural' && !curve ? natural * size : box.width;
  let shift = 0;
  if (sizing.mode === 'box') {
    if (sizing.down === 'centre') shift = (box.height - height) / 2;
    else if (sizing.down === 'end') shift = box.height - height;
    if (height > box.height + 1e-6 || natural > room + 1e-9) overflows = true;
  }
  const placed = lines.flatMap((line, i) =>
    placeLine(setter, line, width, (tops[i] as number) * size + shift).map((part, n) =>
      line.opens && n === 0 ? { ...part, opens: true as const } : part,
    ),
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
  const { tracking } = setter.style;
  if (setter.width(paragraph) <= room) return [paragraph];
  const parts = pieces(paragraph).flatMap((piece) => splitWide(setter, piece, room, even));
  const run = (from: number, to: number) => joined(parts.slice(from, to));
  const width = (from: number, to: number) => setter.width(run(from, to));
  const own = parts.map(({ text, glue }) => setter.width(text + glue) + tracking);
  let starts = fill(parts.length, width, (i) => own[i] as number, room);
  if (even && parts.length <= FEW_TO_EVEN.words && paragraph.length <= FEW_TO_EVEN.letters) {
    const count = most > 0 ? Math.min(most, starts.length) : starts.length;
    for (const found of narrowest(parts.length, count, width, room)) starts = found;
  }
  return starts.map((from, i) => run(from, starts[i + 1] ?? parts.length));
}

/** A word wider than the line is broken anywhere, or it would run out of the box. */
function splitWide(setter: Setter, piece: Piece, room: number, even: boolean): Piece[] {
  if (even || setter.width(piece.text) <= room) return [piece];
  const chars = splitGraphemes(piece.text);
  const run = (from: number, to: number) => chars.slice(from, to).join('');
  const { tracking } = setter.style;
  const starts = fill(
    chars.length,
    (from, to) => setter.width(run(from, to)),
    (i) => setter.width(chars[i] as string) + tracking,
    room,
  );
  return starts.map((from, i) => {
    const end = starts[i + 1];
    if (end === undefined) return { ...piece, text: run(from, chars.length) };
    return { text: run(from, end), glue: '', hyphen: '' };
  });
}

/** Cuts a line to its width with an ellipsis. */
function shorten(setter: Setter, text: string, room: number, always: boolean): string {
  const whole = setter.line(text);
  if (!always && whole.width <= room) return text;
  const parts = splitGraphemes(text);
  const cut = (keep: number) => `${parts.slice(0, keep).join('').trimEnd()}\u2026`;
  const most = always ? parts.length : parts.length - 1;
  if (most <= 3) return `${parts.slice(0, 3).join('')}\u2026`;
  // How far each letter reaches in the whole line says nearly where to cut it.
  const advances = new Float64Array(text.length + 1);
  for (const { cluster, advance } of whole.glyphs) {
    advances[cluster] = (advances[cluster] as number) + advance + setter.style.tracking;
  }
  let guess = 3;
  let used = setter.width('\u2026');
  let at = 0;
  for (const [i, part] of parts.entries()) {
    for (const end = at + part.length; at < end; at++) used += advances[at] as number;
    if (used <= room) guess = i + 1;
  }
  const keep = furthest(guess, 3, most, (n) => setter.width(cut(n)) <= room);
  return keep > 3 ? cut(keep) : `${parts.slice(0, 3).join('')}\u2026`;
}
