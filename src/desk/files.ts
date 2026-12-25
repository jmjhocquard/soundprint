import { LIMITS, type ReadResult, readDoc, readDocText } from '../doc/read.ts';
import type { Doc, DocObject } from '../doc/types.ts';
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

export const isAudio = ({ name, type }: File): boolean =>
  type.startsWith('audio/') || /\.(wav|mp3|m4a|aac|og[ga]|opus|flac|webm)$/i.test(name);

/** Pictures that a document shows, each once. */
export function assetsOf(objects: readonly DocObject[]): string[] {
  const all = objects.flatMap((object) =>
    object.kind === 'group'
      ? assetsOf(object.children)
      : object.kind === 'image'
        ? [object.asset]
        : [],
  );
  return [...new Set(all)];
}

/** A document as a file. One with pictures is packed together with them. */
export async function docFile(
  doc: Doc,
  pictureOf: (asset: string) => Blob | undefined,
): Promise<Blob> {
  const pictures: Record<string, string> = {};
  for (const asset of assetsOf(doc.objects)) {
    const file = pictureOf(asset);
    if (file) pictures[asset] = `data:${file.type};base64,${await toBase64(file)}`;
  }
  const whole = Object.keys(pictures).length > 0 ? { document: doc, pictures } : doc;
  return new Blob([JSON.stringify(whole)], { type: 'application/json' });
}

async function toBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parts: string[] = [];
  // Three bytes make four letters, so parts of a multiple of three can be joined.
  for (let i = 0; i < bytes.length; i += 24_576) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24_576))));
  }
  return parts.join('');
}

const MOST_BYTES = 250_000_000;
const PICTURE = /^data:(image\/(?:png|jpeg));base64,([A-Za-z\d+/]+={0,2})$/;

export interface Unpacked {
  read: ReadResult;
  pictures: ReadonlyMap<string, Blob>;
}

/** Nothing in the file is trusted: names, kinds and lengths are checked before anything is used. */
export async function readDocFile(file: Blob): Promise<Unpacked> {
  const none = new Map<string, Blob>();
  if (file.size > MOST_BYTES) return { read: { ok: false, reason: 'too-large' }, pictures: none };
  const text = await file.text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { read: { ok: false, reason: 'not-json' }, pictures: none };
  }
  const packed = raw as { document?: unknown; pictures?: unknown } | null;
  if (typeof packed !== 'object' || !packed?.document)
    return { read: readDocText(text), pictures: none };
  if (JSON.stringify(packed.document).length > LIMITS.json) {
    return { read: { ok: false, reason: 'too-large' }, pictures: none };
  }
  const read = readDoc(packed.document);
  if (!read.ok || typeof packed.pictures !== 'object') return { read, pictures: none };
  const given = new Map(Object.entries(packed.pictures ?? {}));
  const pictures = new Map<string, Blob>();
  for (const asset of assetsOf(read.doc.objects)) {
    const value: unknown = given.get(asset);
    const [, type, letters] = (typeof value === 'string' && PICTURE.exec(value)) || [];
    if (!type || !letters || letters.length % 4) continue;
    const bytes = Uint8Array.from(atob(letters), (letter) => letter.charCodeAt(0));
    pictures.set(asset, new Blob([bytes], { type }));
  }
  return { read, pictures };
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
