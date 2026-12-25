import type { Doc } from '../doc/types.ts';
import type { Pictures } from '../output/rasters.ts';
import type { Scene, SceneNode } from '../scene/types.ts';
import { type FileKind, isPixels, MOST_PIXELS, type PngChoice } from './files.ts';

/** What a person has chosen for the next file. */
export interface ExportChoice {
  kind: FileKind;
  /** The place in the list of sizes, so that it still means the same on another sheet, or the longer side. */
  size: number | { longest: number };
  /** Of a JPEG or a WebP, in percent. */
  quality: number;
  bare: boolean;
  bleed: boolean;
  marks: boolean;
}

export const FIRST_CHOICE: ExportChoice = {
  ...{ kind: 'png', size: 1, quality: 92 },
  ...{ bare: false, bleed: true, marks: true },
};

export interface Purpose {
  id: string;
  name: string;
  hint: string;
  choice: Partial<ExportChoice>;
}

/** Where a file is going, and what it then has to be. */
export const PURPOSES: readonly Purpose[] = [
  {
    id: 'shop',
    name: 'A print shop',
    hint: 'A PDF with bleed and crop marks. Its colours are RGB, so ask the printer how they convert them.',
    choice: { kind: 'pdf', bare: false, bleed: true, marks: true },
  },
  {
    id: 'home',
    name: 'My own printer',
    hint: 'A PDF of the trimmed sheet. Print it at actual size.',
    choice: { kind: 'pdf', bare: false, bleed: false, marks: false },
  },
  {
    id: 'lab',
    name: 'A photo lab',
    hint: 'A large JPEG of the trimmed sheet.',
    choice: { kind: 'jpeg', size: 1, quality: 100, bleed: false },
  },
  {
    id: 'online',
    name: 'Posts and messages',
    hint: 'A PNG of 2160 pixels, which every app takes.',
    choice: { kind: 'png', size: { longest: 2160 }, bare: false, bleed: false },
  },
  {
    id: 'overlay',
    name: 'A layer without paper',
    hint: 'A transparent PNG, to lay over a photograph or cloth.',
    choice: { kind: 'png', size: 1, bare: true, bleed: false },
  },
  {
    id: 'drawing',
    name: 'A drawing program',
    hint: 'An SVG with a named group for each object and each ink.',
    choice: { kind: 'svg', bare: false, bleed: true },
  },
];

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether everything is still as that purpose asks for. */
export const serves = (choice: ExportChoice, { choice: asked }: Purpose): boolean =>
  Object.entries(asked).every(([key, value]) => same(choice[key as keyof ExportChoice], value));

/** Pixels of the shortest and the longest side that can be asked for. */
export const OWN_SIZE = { least: 16, most: MOST_PIXELS };

/** Pixels of the longer side. */
export function longestOf({ size }: Pick<ExportChoice, 'size'>, sizes: readonly PngChoice[]) {
  if (typeof size === 'object') {
    return Math.max(OWN_SIZE.least, Math.min(OWN_SIZE.most, Math.round(size.longest)));
  }
  return sizes[Math.min(sizes.length - 1, size)]?.longest ?? 2000;
}

const CONTROL = /\p{Cc}|\p{Cf}/gu;
/** What Windows, macOS or a web address would take for something else. */
const TROUBLE = /[\\/:*?"<>|%#]+/g;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const LONGEST_NAME = 100;

/** A name for a file that every system takes. Empty when nothing of it is left. */
export function fileStem(text: string): string {
  const clean = text
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(CONTROL, '')
    .replace(TROUBLE, '-')
    .replace(/^[\s.-]+/, '');
  const short = [...clean].slice(0, LONGEST_NAME).join('');
  // Windows drops dots and spaces at the end, and with them the difference between two names.
  const stem = short.replace(/[\s.-]+$/, '');
  return RESERVED.test(stem) ? `${stem}-sheet` : stem;
}

export interface Contents {
  /** Pictures and textures, which are pixels even in a PDF or an SVG. */
  pictures: number;
  textures: number;
  /** The picture with the fewest pixels to the inch, when they are few enough to see. */
  coarse: { name: string; dpi: number } | null;
}

/** Below this a picture begins to look soft in the hand. */
const SOFT = 150;

/** What of a scene cannot stay a drawing. */
export function contentsOf(scene: Scene, pictures: Pictures): Contents {
  const found: Contents = { pictures: 0, textures: 0, coarse: null };
  const look = (nodes: readonly SceneNode[]): void => {
    for (const node of nodes) {
      if (node.kind === 'texture') found.textures++;
      if (node.kind === 'branch') {
        if (node.mask) look(node.mask);
        look(node.children);
      }
      // The dots of a halftone are drawn, not stored.
      if (node.kind !== 'picture' || node.treatment === 'halftone') continue;
      const raster = pictures(node.asset);
      if (!raster) continue;
      found.pictures++;
      // The squares of a dither are meant to be seen.
      if (node.treatment === 'dither') continue;
      const [a, b] = node.matrix;
      const inches = (node.picture.width * Math.hypot(a, b)) / 25.4;
      const dpi = Math.round(raster.width / inches);
      if (dpi < (found.coarse?.dpi ?? SOFT)) found.coarse = { name: node.name, dpi };
    }
  };
  look(scene.nodes);
  return found;
}

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** Says in a sentence or two what a person should know before the file is made. */
export function aboutFile(
  kind: FileKind,
  { pictures, textures, coarse }: Contents,
  unit: Doc['page']['unit'],
): string {
  const soft =
    coarse && unit !== 'px'
      ? ` “${coarse.name}” has only ${coarse.dpi} pixels to the inch at this size and may look soft.`
      : '';
  if (isPixels(kind)) return soft.trim();
  const parts = [
    ...(pictures ? [counted(pictures, 'picture')] : []),
    ...(textures ? [counted(textures, 'texture')] : []),
  ];
  const stays = pictures + textures === 1 ? 'stays' : 'stay';
  return parts.length
    ? `All of it is drawn as shapes but ${parts.join(' and ')}, which ${stays} pixels.${soft}`
    : 'All of it is drawn as shapes, the letters too.';
}
