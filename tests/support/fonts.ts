import { readFileSync } from 'node:fs';
import type { Face } from '../../src/sheet/model.ts';
import {
  createTypesetter,
  type FontFiles,
  type SystemMeasure,
} from '../../src/sheet/typesetter.ts';

const FILES: Record<Face, readonly [string, number]> = {
  grotesk: ['schibsted-grotesk', 900],
  wide: ['unbounded', 700],
  condensed: ['big-shoulders-display', 800],
  serif: ['gloock', 400],
  mono: ['martian-mono', 300],
  gothic: ['grenze-gotisch', 700],
  caption: ['fragment-mono', 400],
};

/** The fonts the app ships, read from the package instead of the network. */
export function loadTestType(measure?: SystemMeasure) {
  const read = (name: string, subset: string, weight: number) => {
    const path = `@fontsource/${name}/files/${name}-${subset}-${weight}-normal.woff`;
    const file = readFileSync(new URL(`../../node_modules/${path}`, import.meta.url));
    return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  };
  const files: FontFiles = Object.fromEntries(
    Object.entries(FILES).map(([face, [name, weight]]) => [
      face,
      [read(name, 'latin', weight), read(name, 'latin-ext', weight)],
    ]),
  );
  return createTypesetter(files, measure);
}
