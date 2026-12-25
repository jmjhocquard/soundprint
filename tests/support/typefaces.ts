import { readFileSync } from 'node:fs';
import { CATALOGUE } from '../../src/fonts/catalogue.ts';
import { unpackFont } from '../../src/fonts/container.ts';
import './woff2.ts';
import { FontLibrary } from '../../src/fonts/library.ts';
import { type Cut, OpenFont } from '../../src/text/engine.ts';
import type { Typefaces } from '../../src/text/layout.ts';

/** The very files 1.1.0 shipped, under the names the library gives these families. */
const FILES: Record<string, readonly [string, number]> = {
  'schibsted-grotesk': ['schibsted-grotesk', 900],
  unbounded: ['unbounded', 700],
  'big-shoulders': ['big-shoulders-display', 800],
  gloock: ['gloock', 400],
  'martian-mono': ['martian-mono', 300],
  'grenze-gotisch': ['grenze-gotisch', 700],
  'fragment-mono': ['fragment-mono', 400],
};

/** What 1.x noted by hand about each of them. */
const NOTES: Record<string, { cap: number; loose?: RegExp }> = {
  'schibsted-grotesk': { cap: 0.7 },
  unbounded: { cap: 0.75 },
  'big-shoulders': { cap: 0.8 },
  gloock: { cap: 0.75, loose: /[FTVWY][ij\u00ec-\u00ef]/ },
  'martian-mono': { cap: 0.8 },
  'grenze-gotisch': { cap: 0.6 },
  'fragment-mono': { cap: 0.7 },
};

export async function classicTypefaces(): Promise<Typefaces> {
  const open = new Map<string, Cut[]>();
  for (const [id, [name, weight]] of Object.entries(FILES)) {
    const cuts: Cut[] = [];
    for (const subset of ['latin', 'latin-ext']) {
      const path = `../../node_modules/@fontsource/${name}/files/${name}-${subset}-${weight}-normal.woff`;
      const file = readFileSync(new URL(path, import.meta.url));
      const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
      cuts.push(new OpenFont(await unpackFont(bytes as ArrayBuffer)).at({}));
    }
    open.set(id, cuts);
  }
  return {
    cuts: ({ font }) => open.get(font) ?? [],
    notes: (font) => NOTES[font],
  };
}

export const fontFile = async (path: string): Promise<ArrayBuffer> => {
  const file = readFileSync(new URL(`../../public/fonts/${path}`, import.meta.url));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
};

/** The same typefaces from the library of 2.0. */
export async function libraryTypefaces(
  styles: Parameters<FontLibrary['load']>[0] = Object.keys(FILES).map((font) => ({
    ...{ font, italic: false, axes: {} },
  })),
): Promise<Typefaces> {
  const [first, ...rest] = CATALOGUE;
  if (!first) throw new Error('The catalogue is empty.');
  const library = new FontLibrary([first, ...rest], fontFile);
  await library.load(styles);
  return library.faces;
}
