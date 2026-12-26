import { DEMOS } from '../audio/demos.ts';
import type { SoundMap } from '../audio/soundmap.ts';
import { LIMITS, type ReadResult, readDoc, readDocText } from '../doc/read.ts';
import type { Doc, DocObject } from '../doc/types.ts';
import { rebuild } from '../editor/tree.ts';
import { drawScene } from '../output/canvas.ts';
import type { Waiting } from '../output/pause.ts';
import { toPdf } from '../output/pdf.ts';
import { toPhoto } from '../output/photo.ts';
import { CanvasError, pngSize, toPng } from '../output/png.ts';
import type { Pictures } from '../output/rasters.ts';
import { toSvg } from '../output/svg.ts';
import type { Scene } from '../scene/types.ts';
import { packSoundMap, unpackSoundMap } from '../storage/sounds.ts';
import type { KeptFile } from '../storage/store.ts';
import { slugOf } from './messages.ts';
import { pictureName } from './pictures.ts';

export type FileKind = 'pdf' | 'svg' | 'png' | 'jpeg' | 'webp';

export const FILE_KINDS: Record<FileKind, { name: string; ending: string; use: string }> = {
  pdf: { name: 'PDF', ending: 'pdf', use: 'For print shops. Stays sharp at any size.' },
  svg: { name: 'SVG', ending: 'svg', use: 'For drawing programs. One group for each ink.' },
  png: { name: 'PNG', ending: 'png', use: 'Exact pixels, with or without the paper.' },
  jpeg: { name: 'JPEG', ending: 'jpg', use: 'Small files that open everywhere.' },
  webp: { name: 'WebP', ending: 'webp', use: 'The smallest files, for websites.' },
};

/** Files made of pixels, which need a size. The others are drawn anew at any size. */
export const isPixels = (kind: FileKind): boolean => kind !== 'pdf' && kind !== 'svg';

export interface FileOptions {
  kind: FileKind;
  /** Pixels of the longer side of a file made of pixels. */
  longest: number;
  /** Of a JPEG or a WebP, from 0 to 100. */
  quality: number;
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

/** Sizes in pixels that make sense for a sheet, smallest first. */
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
  { kind, longest, quality, bare, bleed, marks }: FileOptions,
  pictures: Pictures,
  { signal, onStep }: Waiting = {},
): Promise<Blob> {
  // A JPEG cannot be transparent.
  const how = { ground: !bare || kind === 'jpeg', bleed, pictures, signal, onStep };
  if (kind === 'pdf') return toPdf(scene, { ...how, marks });
  if (kind === 'png') return toPng(scene, { ...how, longest });
  if (kind !== 'svg') return toPhoto(scene, { ...how, kind, longest, quality: quality / 100 });
  const text = await toSvg(scene, { ...how, unit: unit === 'px' ? 'px' : 'mm' });
  return new Blob([text], { type: 'image/svg+xml' });
}

const LOOK_LONGEST = 520;

/** A small picture of a finished sheet, to be kept beside its document. */
export async function pictureOf(scene: Scene, pictures: Pictures): Promise<KeptFile | null> {
  const scale = LOOK_LONGEST / Math.max(scene.width, scene.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(scene.width * scale));
  canvas.height = Math.max(1, Math.round(scene.height * scale));
  const context = canvas.getContext('2d');
  if (!context) return null;
  drawScene(context, scene, [scale, 0, 0, scale, 0, 0], { ground: true, pictures });
  const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  return file && { type: file.type, bytes: await file.arrayBuffer() };
}

export const exportFailure = (error: unknown): string =>
  error instanceof CanvasError || error instanceof RangeError
    ? 'This browser cannot make a picture that large. Choose a smaller size, or save a PDF or SVG.'
    : 'The file could not be made. Try another format.';

/** `.json` at the end lets a phone's file picker find it again. */
export const DOC_ENDING = '.soundprint.json';
export const isDocFile = ({ name, type }: File): boolean =>
  type === 'application/json' || /\.(json|soundprint)$/i.test(name);

/** What a file picker offers as sound. Some systems know no type for these endings. */
export const AUDIO_FILES =
  'audio/*,.wav,.mp3,.m4a,.aac,.ogg,.oga,.opus,.flac,.webm,.aif,.aiff,.aifc';

export const isAudio = ({ name, type }: File): boolean =>
  type.startsWith('audio/') || /\.(wav|mp3|m4a|aac|og[ga]|opus|flac|webm|aiff?|aifc)$/i.test(name);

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

/** Sounds that a document is drawn from and that cannot be made again, each once. */
export function soundsOf({ sound, objects, series }: Doc): string[] {
  const inside = (all: readonly DocObject[]): string[] =>
    all.flatMap((object) =>
      object.kind === 'group'
        ? inside(object.children)
        : object.kind === 'art' && object.sound
          ? [object.sound]
          : [],
    );
  const sheets = series?.sheets.map((sheet) => sheet.sound.id) ?? [];
  const all = [...(sound ? [sound.id] : []), ...inside(objects), ...sheets];
  return [...new Set(all)].filter((id) => !DEMOS.some((demo) => demo.id === id));
}

/** A sound without its audio: enough to draw from, not enough to hear. */
export type Measured = { name: string; map: SoundMap };

/**
 * A document as a file, packed together with its pictures and with what was
 * measured in its sounds. Fonts and audio are never part of it: they belong to
 * somebody, and a file is made to be passed on.
 */
export async function docFile(
  doc: Doc,
  pictureOf: (asset: string) => Blob | undefined,
  soundOf: (id: string) => Measured | null = () => null,
): Promise<Blob> {
  if (JSON.stringify(doc).length > LIMITS.json) throw new TooLargeError();
  const pictures = new Map<string, string>();
  for (const asset of assetsOf(doc.objects)) {
    const file = pictureOf(asset);
    if (file) pictures.set(asset, `data:${file.type};base64,${await toBase64(file)}`);
  }
  const sounds = new Map<string, unknown>();
  for (const id of soundsOf(doc)) {
    const sound = soundOf(id);
    if (sound) sounds.set(id, { name: sound.name, map: packSoundMap(sound.map) });
  }
  const packed = {
    ...(pictures.size > 0 && { pictures: Object.fromEntries(pictures) }),
    ...(sounds.size > 0 && { sounds: Object.fromEntries(sounds) }),
  };
  const whole = Object.keys(packed).length > 0 ? { document: doc, ...packed } : doc;
  const file = new Blob([JSON.stringify(whole)], { type: 'application/json' });
  // Better no file than one that cannot be opened.
  if (file.size > MOST_BYTES) throw new TooLargeError();
  return file;
}

/** Said to a person as it stands. */
export class TooLargeError extends Error {
  override name = 'TooLargeError';
  override message =
    'This document is too large for a file that can be opened again. Take out some pictures, or some of the largest drawn paths.';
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
  sounds: ReadonlyMap<string, Measured>;
}

/** Nothing in the file is trusted: names, kinds and lengths are checked before anything is used. */
export async function readDocFile(file: Blob): Promise<Unpacked> {
  const none = { pictures: new Map<string, Blob>(), sounds: new Map<string, Measured>() };
  if (file.size > MOST_BYTES) return { read: { ok: false, reason: 'too-large' }, ...none };
  const text = await file.text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { read: { ok: false, reason: 'not-json' }, ...none };
  }
  const packed = raw as { document?: unknown; pictures?: unknown; sounds?: unknown } | null;
  if (typeof packed !== 'object' || !packed?.document) return { read: readDocText(text), ...none };
  if (JSON.stringify(packed.document).length > LIMITS.json) {
    return { read: { ok: false, reason: 'too-large' }, ...none };
  }
  const read = readDoc(packed.document);
  if (!read.ok) return { read, ...none };
  const sounds = new Map<string, Measured>();
  const measured = entriesOf(packed.sounds);
  for (const id of soundsOf(read.doc)) {
    const { name, map: given } = (measured.get(id) ?? {}) as { name?: unknown; map?: unknown };
    const map = unpackSoundMap(given);
    if (map) sounds.set(id, { name: typeof name === 'string' ? name.slice(0, 500) : '', map });
  }
  const given = entriesOf(packed.pictures);
  const pictures = new Map<string, Blob>();
  const names = new Map<string, string>();
  for (const asset of assetsOf(read.doc.objects)) {
    const value: unknown = given.get(asset);
    const [, type, letters] = (typeof value === 'string' && PICTURE.exec(value)) || [];
    if (!type || !letters || letters.length % 4) continue;
    const bytes = Uint8Array.from(atob(letters), (letter) => letter.charCodeAt(0));
    const picture = new Blob([bytes], { type });
    // A name that is not made from what is in the file could belong to another picture here.
    const name = await pictureName(picture);
    names.set(asset, name);
    pictures.set(name, picture);
  }
  const doc = rebuild(read.doc, (object) =>
    object.kind === 'image'
      ? { ...object, asset: names.get(object.asset) ?? object.asset }
      : object,
  );
  return { read: { ...read, doc }, pictures, sounds };
}

const entriesOf = (raw: unknown): ReadonlyMap<string, unknown> =>
  new Map(typeof raw === 'object' && raw !== null ? Object.entries(raw) : []);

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
