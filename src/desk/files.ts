import { type ReadResult, readDocText } from '../doc/read.ts';
import type { Doc } from '../doc/types.ts';
import { toPdf } from '../output/pdf.ts';
import { CanvasError, pngSize, toPng } from '../output/png.ts';
import type { Pictures } from '../output/rasters.ts';
import { toSvg } from '../output/svg.ts';
import type { Scene } from '../scene/types.ts';
import { slugOf } from '../studio/messages.ts';

export type FileKind = 'pdf' | 'svg' | 'png';

export interface FileOptions {
  kind: FileKind;
  /** Pixels of the longer side of a PNG. */
  longest: number;
  /** Leaves out the colour of the sheet. */
  bare: boolean;
  bleed: boolean;
  marks: boolean;
}

/** Print resolutions, for a sheet measured in something one can hold. */
const DENSITIES = [
  { dpi: 150, use: 'For a screen or a proof.' },
  { dpi: 300, use: 'For print.' },
  { dpi: 600, use: 'For fine print and small sheets.' },
] as const;
const FACTORS = [
  { by: 1, use: 'At its own size.' },
  { by: 2, use: 'For sharp screens.' },
  { by: 4, use: 'For print.' },
] as const;

/** The longest side that every browser here can draw. */
export const MOST_PIXELS = 12_000;

export interface PngChoice {
  longest: number;
  width: number;
  height: number;
  use: string;
}

/** Sizes of a PNG that make sense for a sheet, smallest first. */
export function pngChoices(scene: Scene, unit: Doc['page']['unit'], bleed: boolean): PngChoice[] {
  const around = bleed ? scene.bleed * 2 : 0;
  const long = Math.max(scene.width, scene.height) + around;
  const wishes =
    unit === 'px'
      ? FACTORS.map(({ by, use }) => ({ wish: (long / 25.4) * 96 * by, use }))
      : DENSITIES.map(({ dpi, use }) => ({ wish: (long / 25.4) * dpi, use: `${dpi} dpi. ${use}` }));
  const choices = wishes.flatMap(({ wish, use }) => {
    const longest = Math.round(wish);
    if (longest > MOST_PIXELS || longest < 1) return [];
    const { width, height } = pngSize(scene, { longest, bleed });
    return [{ longest, width, height, use }];
  });
  if (choices.length === wishes.length) return choices;
  const { width, height } = pngSize(scene, { longest: MOST_PIXELS, bleed });
  return [...choices, { longest: MOST_PIXELS, width, height, use: 'As large as it goes.' }];
}

/** The name of a document as a file, without its ending. */
export const stemOf = (doc: Doc): string =>
  slugOf(doc.name) || slugOf(doc.details.title ?? '') || 'soundprint';

export async function toFile(
  scene: Scene,
  unit: Doc['page']['unit'],
  { kind, longest, bare, bleed, marks }: FileOptions,
  pictures: Pictures,
): Promise<Blob> {
  const how = { ground: !bare, bleed, pictures };
  if (kind === 'pdf') return toPdf(scene, { ...how, marks });
  if (kind === 'png') return toPng(scene, { ...how, longest });
  const text = await toSvg(scene, { ...how, unit: unit === 'px' ? 'px' : 'mm' });
  return new Blob([text], { type: 'image/svg+xml' });
}

export const exportFailure = (error: unknown): string =>
  error instanceof CanvasError || error instanceof RangeError
    ? 'This browser cannot make a PNG that large. Choose a smaller size, or save an SVG or PDF.'
    : 'The file could not be made. Try another format.';

/** `.json` at the end lets a phone's file picker find it again. */
export const DOC_ENDING = '.soundprint.json';
export const isDocFile = ({ name, type }: File): boolean =>
  type === 'application/json' || /\.(json|soundprint)$/i.test(name);

export const docFile = (doc: Doc): Blob =>
  new Blob([JSON.stringify(doc)], { type: 'application/json' });

export async function readDocFile(file: File): Promise<ReadResult> {
  // Four bytes to a character at most, so a longer file is refused without reading it.
  if (file.size > 32_000_000) return { ok: false, reason: 'too-large' };
  return readDocText(await file.text());
}

export function openFailure(reason: Extract<ReadResult, { ok: false }>['reason']): string {
  switch (reason) {
    case 'not-json':
    case 'not-a-document':
      return 'That file is not a Soundprint document.';
    case 'too-large':
      return 'That document is too large to open.';
    case 'newer':
      return 'That document was made with a newer Soundprint. Reload the page to get it.';
    case 'older':
      return 'That document is in a format that is no longer read.';
  }
}
