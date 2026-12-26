import bidiFactory from 'bidi-js';
import type { Cut, Glyph, OpenFont } from './engine.ts';

const bidi = bidiFactory();

const SCRIPTS: readonly (readonly [RegExp, string])[] = (
  [
    ['Latin', 'Latn'],
    ['Greek', 'Grek'],
    ['Cyrillic', 'Cyrl'],
    ['Arabic', 'Arab'],
    ['Hebrew', 'Hebr'],
    ['Devanagari', 'Deva'],
    ['Bengali', 'Beng'],
    ['Tamil', 'Taml'],
    ['Thai', 'Thai'],
    ['Georgian', 'Geor'],
    ['Armenian', 'Armn'],
    ['Han', 'Hani'],
    ['Hiragana', 'Hira'],
    ['Katakana', 'Kana'],
    ['Hangul', 'Hang'],
  ] as const
).map(([name, code]) => [new RegExp(`\\p{Script=${name}}`, 'u'), code]);

export const scriptOf = (text: string): string | undefined =>
  SCRIPTS.find(([pattern]) => pattern.test(text))?.[1];

/** Letters of these join or stack, so space may not be put between them. */
const JOINED: ReadonlySet<string> = new Set(['Arab', 'Deva', 'Beng', 'Taml']);
/** Whether some of a text is written in letters that run into each other. */
export const runsOn = (text: string): boolean =>
  SCRIPTS.some(([pattern, code]) => JOINED.has(code) && pattern.test(text));
const IGNORABLE = /^\p{Default_Ignorable_Code_Point}$/u;

/** Whether a font can print a character with everything on it. */
export const hasAll = (font: OpenFont, character: string): boolean =>
  [...character].every(
    (char) => font.covers(char.codePointAt(0) as number) || IGNORABLE.test(char),
  );

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

interface Run {
  start: number;
  end: number;
  level: number;
  cut: Cut;
  script: string | undefined;
  missing: boolean;
}

/** A glyph in its place on a line, in ems from the start of its baseline. y is down. */
export interface PlacedGlyph {
  cut: Cut;
  id: number;
  cluster: number;
  x: number;
  y: number;
  advance: number;
}

export interface Shaped {
  text: string;
  /** From left to right. */
  glyphs: readonly PlacedGlyph[];
  /** In ems. Tracking after the last glyph is not part of it. */
  width: number;
  /** Characters none of the fonts have. */
  missing: string;
  rtl: boolean;
}

export interface ShapeOptions {
  tracking: number;
  features: Readonly<Record<string, number>>;
  language?: string;
  direction?: 'auto' | 'ltr' | 'rtl';
  /** Pairs that would collide if kerned. */
  loose?: RegExp | undefined;
}

/** Runs in logical order. Each has one level, one script and one font, and whole graphemes. */
function itemise(text: string, cuts: readonly Cut[], direction: 'auto' | 'ltr' | 'rtl') {
  const { levels, paragraphs } = bidi.getEmbeddingLevels(text, direction);
  const runs: Run[] = [];
  for (const { segment, index } of graphemes.segment(text)) {
    const found = cuts.find(({ font }) => hasAll(font, segment));
    const cut = found ?? (cuts[0] as Cut);
    const level = levels[index] as number;
    const script = scriptOf(segment);
    const last = runs.at(-1);
    // As in CSS, a space takes the first font that has it, not the font of the word before.
    if (
      last &&
      last.level === level &&
      last.cut === cut &&
      last.missing === !found &&
      (!script || !last.script || script === last.script)
    ) {
      last.end = index + segment.length;
      last.script ??= script;
    } else {
      runs.push({
        start: index,
        end: index + segment.length,
        level,
        cut,
        script,
        missing: !found,
      });
    }
  }
  return { runs, rtl: ((paragraphs[0]?.level ?? 0) & 1) === 1 };
}

/** Runs from left to right: rule L2 of the bidirectional algorithm, on whole runs. */
function visual(runs: readonly Run[]): Run[] {
  const out = [...runs];
  const top = runs.reduce((most, { level }) => Math.max(most, level), 0);
  for (let level = top; level > 0; level--) {
    for (let i = 0; i < out.length; i++) {
      if ((out[i] as Run).level < level) continue;
      let j = i;
      while (j < out.length && (out[j] as Run).level >= level) j++;
      out.splice(i, j - i, ...out.slice(i, j).reverse());
      i = j;
    }
  }
  return out;
}

/** Where a run has to be cut so that a colliding pair is not kerned together. */
function looseCuts(text: string, run: Run, loose: RegExp | undefined): number[] {
  if (!loose) return [run.start, run.end];
  const cuts = [run.start];
  for (let i = run.start + 1; i < run.end; i++) {
    if (loose.test(text.slice(i - 1, i + 1))) cuts.push(i);
  }
  return [...cuts, run.end];
}

/** Sets one line, without breaking it. */
export function shapeLine(text: string, cuts: readonly Cut[], options: ShapeOptions): Shaped {
  const { tracking, language = 'en', direction = 'auto', loose } = options;
  // A ligature cannot be spaced out, so tracked text does without.
  const features = tracking === 0 ? options.features : { liga: 0, clig: 0, ...options.features };
  const { runs, rtl } = itemise(text, cuts, direction);
  const glyphs: PlacedGlyph[] = [];
  let x = 0;
  let trailing = 0;
  for (const run of visual(runs)) {
    const { cut } = run;
    const own = JOINED.has(run.script ?? '') ? 0 : tracking;
    const rightToLeft = (run.level & 1) === 1;
    const pieces = looseCuts(text, run, loose);
    for (let p = 0; p + 1 < pieces.length; p++) {
      const shaped = cut.shape(text, pieces[p] as number, pieces[p + 1] as number, {
        rtl: rightToLeft,
        script: run.script ?? 'Latn',
        language,
        features,
      });
      shaped.forEach((glyph: Glyph, i) => {
        const advance = glyph.advance / cut.upem;
        glyphs.push({
          cut,
          id: glyph.id,
          cluster: glyph.cluster,
          x: x + glyph.dx / cut.upem,
          y: -glyph.dy / cut.upem,
          advance,
        });
        // Marks share the cluster of their letter, and space goes after all of it.
        const ends = shaped[i + 1]?.cluster !== glyph.cluster;
        trailing = ends && advance !== 0 ? own : ends ? trailing : 0;
        x += advance + (ends ? own : 0);
      });
    }
  }
  return {
    text,
    glyphs,
    width: Math.max(0, x - trailing),
    missing: runs
      .filter(({ missing }) => missing)
      .map(({ start, end }) => text.slice(start, end))
      .join(''),
    rtl,
  };
}

const IDEOGRAPH =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u;
const SPACELESS = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** Whether words of it stand together without spaces. */
export const isDense = (text: string): boolean => IDEOGRAPH.test(text) || SPACELESS.test(text);
/** May not start a line, or end one. After Unicode Line Breaking, classes CL, EX, NS and OP. */
const NOT_FIRST =
  /^[\u3001\u3002\uff0c\uff0e\u30fb\uff1a\uff1b\uff1f\uff01\u3009\u300b\u300d\u300f\u3011\u3015\u30fc\u3041\u3043\u3045\u3047\u3049\u3063\u3083\u3085\u3087\u30a1\u30a3\u30a5\u30a7\u30a9\u30c3\u30e3\u30e5\u30e7\uff09\])}.,;:!?%\u2019\u201d]/u;
const NOT_LAST = /[\u3008\u300a\u300c\u300e\u3010\u3014\uff08[({\u2018\u201c]$/u;

export interface Piece {
  text: string;
  /** Printed after it when the line goes on. */
  glue: string;
  /** Printed after it when the line ends here. */
  hyphen: string;
}

/**
 * The parts a paragraph may be broken into: after spaces, hyphens and soft
 * hyphens, between ideographs, and between the words of scripts without spaces.
 */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let word = '';
  const finish = (glue: string, hyphen = '') => {
    if (word || glue) out.push({ text: word, glue, hyphen });
    word = '';
  };
  const spaceless = SPACELESS.test(text)
    ? new Set(
        Array.from(
          new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text),
          ({ index }) => index,
        ),
      )
    : null;
  const segments = [...graphemes.segment(text)];
  for (const [i, { segment, index }] of segments.entries()) {
    const next = segments[i + 1]?.segment ?? '';
    // No-break spaces are left out on purpose.
    if (/^[ \u2000-\u2006\u2008-\u200a\u205f]$/.test(segment)) {
      const last = out.at(-1);
      if (!word && last && last.glue) last.glue += segment;
      else finish(segment);
      continue;
    }
    if (segment === '\u200b') {
      finish('');
      continue;
    }
    if (segment === '\u00ad') {
      finish('', '-');
      continue;
    }
    word += segment;
    if (/^[-\u2010\u2013\u2014/]$/.test(segment) && /^[\p{L}\p{N}]/u.test(next)) {
      // Between figures these are a range, a date or a minus.
      if (!(/\p{N}/u.test(next) && /\p{N}.$/u.test(word))) finish('');
      continue;
    }
    if (!next || NOT_FIRST.test(next) || NOT_LAST.test(segment)) continue;
    if (IDEOGRAPH.test(segment) || IDEOGRAPH.test(next)) finish('');
    else if (spaceless?.has(index + segment.length) && SPACELESS.test(next)) finish('');
  }
  finish('');
  return out;
}

export const joined = (list: readonly Piece[]): string =>
  list.map(({ text, glue, hyphen }, i) => text + (i < list.length - 1 ? glue : hyphen)).join('');

export const splitGraphemes = (text: string): string[] =>
  Array.from(graphemes.segment(text), ({ segment }) => segment);
