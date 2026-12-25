import type { TextStyle } from '../doc/types.ts';
import { type Cut, OpenFont } from '../text/engine.ts';
import type { Typefaces } from '../text/layout.ts';
import { unpackFont } from './container.ts';

/** One upright or italic drawing of a family. Its files share out the characters. */
export interface FontFace {
  /** Of a font with a single weight. A variable one leaves it out. */
  weight?: number | undefined;
  /** In percent, where a family has several widths as files of their own. */
  width?: number | undefined;
  italic?: boolean | undefined;
  files: readonly string[];
}

export interface FontFamily {
  id: string;
  name: string;
  faces: readonly [FontFace, ...FontFace[]];
  /** Height of the capitals in ems, where the font itself says it wrongly. */
  cap?: number | undefined;
  /** Pairs that would collide if kerned. */
  loose?: RegExp | undefined;
}

export type FontState = 'idle' | 'loading' | 'ready' | 'failed' | 'unknown';

type Wanted = Pick<TextStyle, 'font' | 'italic' | 'axes'>;
type Entry =
  | { state: 'loading'; done: Promise<void> }
  | { state: 'ready'; fonts: readonly OpenFont[] }
  | { state: 'failed' };

/** The face of a family that comes nearest: slope first, then width, then weight. */
export function nearestFace(family: FontFamily, { italic, axes }: Wanted): FontFace {
  const weight = axes.wght ?? 400;
  const width = axes.wdth ?? 100;
  const distance = (face: FontFace) =>
    (Boolean(face.italic) === italic ? 0 : 100_000) +
    (face.width === undefined ? 0 : Math.abs(face.width - width) * 100) +
    (face.weight === undefined ? 0 : Math.abs(face.weight - weight));
  return family.faces.reduce((best, face) => (distance(face) < distance(best) ? face : best));
}

/**
 * Fonts by name. Asking for one that is not there yet starts fetching it and
 * answers with nothing, so drawing never waits. One that cannot be had is
 * stood in for by the first family, and `state` says so.
 */
export class FontLibrary {
  readonly #families: Map<string, FontFamily>;
  readonly #standIn: FontFamily;
  readonly #fetch: (url: string) => Promise<ArrayBuffer>;
  readonly #entries = new Map<FontFace, Entry>();
  readonly #listeners = new Set<() => void>();
  #faces: Typefaces;

  constructor(
    families: readonly [FontFamily, ...FontFamily[]],
    fetchFont: (url: string) => Promise<ArrayBuffer> = fetchFile,
  ) {
    this.#families = new Map(families.map((family) => [family.id, family]));
    this.#standIn = families[0];
    this.#fetch = fetchFont;
    this.#faces = this.#snapshot();
  }

  /** What is there now. Another object as soon as anything has changed. */
  get faces(): Typefaces {
    return this.#faces;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  state(style: Wanted): FontState {
    const family = this.#families.get(style.font);
    if (!family) return 'unknown';
    return this.#entries.get(nearestFace(family, style))?.state ?? 'idle';
  }

  /** Neither the font nor the one that stands in for it could be had. */
  lost(style: Wanted): boolean {
    return this.#entries.get(this.#faceOf(style))?.state === 'failed';
  }

  /** Takes in a family, or another face of one, whose font is open already. */
  add(family: FontFamily, face: FontFace, font: OpenFont): void {
    this.#families.set(family.id, family);
    this.#entries.set(face, { state: 'ready', fonts: [font] });
    this.#changed();
  }

  /** Waits until these styles, or what stands in for them, can be set. */
  async load(styles: readonly Wanted[]): Promise<void> {
    // One that fails asks for its stand-in, which has to arrive as well.
    for (let round = 0; round < 2; round++) {
      await Promise.all(
        styles.map((style) => {
          this.#cuts(style);
          const entry = this.#entries.get(this.#faceOf(style));
          return entry?.state === 'loading' ? entry.done : undefined;
        }),
      );
    }
  }

  /** Tries the ones that failed again. */
  retry(): void {
    for (const [face, { state }] of this.#entries) {
      if (state === 'failed') this.#entries.delete(face);
    }
    this.#changed();
  }

  #snapshot(): Typefaces {
    return {
      cuts: (style) => this.#cuts(style),
      notes: (font) => {
        const family = this.#families.get(font);
        const failed = family?.faces.some((face) => this.#entries.get(face)?.state === 'failed');
        return family && !failed ? family : this.#standIn;
      },
    };
  }

  /** The face that is used for a style, which is another one when its own cannot be had. */
  #faceOf(style: Wanted): FontFace {
    const family = this.#families.get(style.font);
    const own = family && nearestFace(family, style);
    if (own && this.#entries.get(own)?.state !== 'failed') return own;
    return nearestFace(this.#standIn, style);
  }

  #cuts(style: Wanted): readonly Cut[] {
    const face = this.#faceOf(style);
    const entry = this.#entries.get(face);
    if (!entry) this.#open(face);
    return entry?.state === 'ready' ? entry.fonts.map((font) => font.at(style.axes)) : [];
  }

  #open(face: FontFace): void {
    const read = async (url: string) => new OpenFont(await unpackFont(await this.#fetch(url)));
    const done = Promise.all(face.files.map(read)).then(
      (fonts) => {
        this.#entries.set(face, { state: 'ready', fonts });
        this.#changed();
      },
      () => {
        this.#entries.set(face, { state: 'failed' });
        this.#changed();
      },
    );
    this.#entries.set(face, { state: 'loading', done });
  }

  #changed(): void {
    this.#faces = this.#snapshot();
    for (const listener of this.#listeners) listener();
  }
}

export async function fetchFile(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Font request failed with status ${response.status}.`);
  return response.arrayBuffer();
}
