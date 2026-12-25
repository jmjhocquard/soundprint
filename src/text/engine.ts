import * as hb from 'harfbuzzjs';
import type { Outline } from './path.ts';

/** One glyph of a shaped run, in font units. */
export interface Glyph {
  id: number;
  /** Index in the text of the first character it stands for. */
  cluster: number;
  advance: number;
  dx: number;
  dy: number;
}

export interface Axis {
  tag: string;
  min: number;
  start: number;
  max: number;
}

export interface RunOptions {
  rtl: boolean;
  /** ISO 15924, such as `Latn`. */
  script: string;
  language: string;
  features: Readonly<Record<string, number>>;
}

/** Vertical measures as shares of the type size. */
export interface Metrics {
  cap: number;
  x: number;
  ascent: number;
  descent: number;
}

/** Fonts at one design position keep their outlines. More positions than this, and the oldest go. */
const MOST_CUTS = 10;

export class FontError extends Error {}

/** A font file, open and checked. */
export class OpenFont {
  readonly #face: hb.Face;
  readonly #cuts = new Map<string, Cut>();
  readonly #covers: ReadonlySet<number>;
  readonly axes: readonly Axis[];
  /** OpenType features the file has. */
  readonly features: ReadonlySet<string>;

  constructor(bytes: ArrayBuffer | Uint8Array) {
    this.#face = new hb.Face(new hb.Blob(bytes));
    // HarfBuzz takes anything for a font and returns an empty one.
    this.#covers = new Set(this.#face.collectUnicodes());
    if (this.#covers.size === 0 || !(this.#face.upem > 0)) {
      throw new FontError('This file is not a font that can be read.');
    }
    this.axes = Object.entries(this.#face.getAxisInfos()).map(([tag, info]) => ({
      tag,
      min: info.min,
      start: info.default,
      max: info.max,
    }));
    this.features = new Set([
      ...this.#face.getTableFeatureTags('GSUB'),
      ...this.#face.getTableFeatureTags('GPOS'),
    ]);
  }

  /** One of the names in the file, by its number in the OpenType specification. */
  name(id: number): string {
    const all = this.#face.listNames().filter(({ nameId }) => nameId === id);
    const own = all.find(({ language }) => /^en/i.test(language)) ?? all[0];
    return own ? this.#face.getName(id, own.language).trim() : '';
  }

  covers(codePoint: number): boolean {
    return this.#covers.has(codePoint);
  }

  get size(): number {
    return this.#covers.size;
  }

  /** The font at a position on its axes. Axes it lacks are ignored. */
  at(axes: Readonly<Record<string, number>>): Cut {
    const position = this.axes.map(({ tag, min, start, max }) => {
      const wanted = axes[tag];
      return Math.max(min, Math.min(max, wanted === undefined ? start : wanted));
    });
    const key = position.join();
    let cut = this.#cuts.get(key);
    if (cut) this.#cuts.delete(key);
    else {
      const font = new hb.Font(this.#face);
      if (position.length) {
        font.setVariations(
          this.axes.map(({ tag }, i) => new hb.Variation(tag, position[i] as number)),
        );
      }
      cut = new Cut(this, font, this.#face.upem);
    }
    this.#cuts.set(key, cut);
    if (this.#cuts.size > MOST_CUTS) {
      this.#cuts.delete(this.#cuts.keys().next().value as string);
    }
    return cut;
  }
}

let pen: hb.DrawFuncs | undefined;
function drawing(): hb.DrawFuncs {
  if (!pen) {
    pen = new hb.DrawFuncs();
    pen.setMoveToFunc((x, y, out) => (out as number[]).push(0, x, y));
    pen.setLineToFunc((x, y, out) => (out as number[]).push(1, x, y));
    pen.setQuadraticToFunc((a, b, x, y, out) => (out as number[]).push(2, a, b, x, y));
    pen.setCubicToFunc((a, b, c, d, x, y, out) => (out as number[]).push(3, a, b, c, d, x, y));
    pen.setClosePathFunc((out) => (out as number[]).push(4));
  }
  return pen;
}

/** A font at one design position. */
export class Cut {
  readonly font: OpenFont;
  readonly upem: number;
  readonly #font: hb.Font;
  readonly #outlines = new Map<number, Outline>();
  #metrics: Metrics | undefined;

  constructor(font: OpenFont, own: hb.Font, upem: number) {
    this.font = font;
    this.#font = own;
    this.upem = upem;
  }

  get metrics(): Metrics {
    if (!this.#metrics) {
      const { ascender, descender } = this.#font.hExtents();
      const measure = (tag: hb.MetricsTag, letter: string, share: number) => {
        // Some fonts leave the field at zero, so the letter itself has the last word.
        const id = this.#font.glyph(letter.codePointAt(0) as number);
        const drawn = id ? this.#font.glyphExtents(id)?.yBearing : undefined;
        const value = this.#font.getMetricPosition(tag) || drawn || ascender * share;
        return value / this.upem;
      };
      this.#metrics = {
        cap: measure(hb.MetricsTag.CAP_HEIGHT, 'H', 0.72),
        x: measure(hb.MetricsTag.X_HEIGHT, 'x', 0.5),
        ascent: ascender / this.upem,
        descent: -descender / this.upem,
      };
    }
    return this.#metrics;
  }

  /** Shapes part of a text. The rest goes along as context for joining letters. */
  shape(text: string, start: number, end: number, options: RunOptions): Glyph[] {
    const buffer = new hb.Buffer();
    buffer.addText(text, start, end - start);
    buffer.setDirection(options.rtl ? hb.Direction.RTL : hb.Direction.LTR);
    buffer.setScript(options.script);
    buffer.setLanguage(options.language);
    const features = Object.entries(options.features).map(
      ([tag, value]) => new hb.Feature(tag, value),
    );
    hb.shape(this.#font, buffer, features);
    return buffer.getGlyphInfosAndPositions().map((glyph) => ({
      id: glyph.codepoint,
      cluster: glyph.cluster,
      advance: glyph.xAdvance ?? 0,
      dx: glyph.xOffset ?? 0,
      dy: glyph.yOffset ?? 0,
    }));
  }

  /** In font units, y up. */
  outline(id: number): Outline {
    let outline = this.#outlines.get(id);
    if (!outline) {
      const points: number[] = [];
      this.#font.drawGlyph(id, drawing(), points);
      outline = points;
      this.#outlines.set(id, outline);
    }
    return outline;
  }
}
