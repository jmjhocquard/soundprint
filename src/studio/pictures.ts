import { isPlainJpeg, withoutProfile } from '../output/jpeg.ts';
import { pixelsIn } from '../output/pixels.ts';
import type { Raster } from '../output/rasters.ts';

/** Said to a person as it stands. */
export class PictureError extends Error {
  override name = 'PictureError';
}

/** Pixels of the longer side that are kept. That is 300 dpi on a sheet of 34 cm. */
const LONGEST = 4000;
const MOST_BYTES = 60_000_000;
/** Of one picture before it is made smaller. The largest cameras stay below. Four bytes each. */
const MOST_PIXELS = 160_000_000;
/** Of all pictures together, as they are kept. About 800 MB, or twelve of the largest. */
const MOST_KEPT = 200_000_000;

interface Kept {
  raster: Raster;
  /** What is saved with a document. Made from the pixels, so it says nothing about place or camera. */
  file: Blob;
}

export interface Imported {
  asset: string;
  natural: { width: number; height: number };
}

export const isPicture = ({ type }: { type: string }): boolean =>
  /^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(type);

/** The pictures of the open document, by name. They never leave this computer. */
export class PictureStore {
  readonly #kept = new Map<string, Kept>();
  /** Those that have to stay. Others make room when there is none left. */
  readonly #needed: () => Iterable<string>;

  constructor(needed: () => Iterable<string> = () => []) {
    this.#needed = needed;
  }

  readonly get = (asset: string): Raster | undefined => this.#kept.get(asset)?.raster;
  file(asset: string): Blob | undefined {
    return this.#kept.get(asset)?.file;
  }

  /** Takes a file in. The same picture is kept only once. */
  async add(file: Blob): Promise<Imported> {
    if (!isPicture(file)) {
      throw new PictureError('That is not a picture this can read. Use a PNG, JPEG or WebP.');
    }
    if (file.size > MOST_BYTES) {
      throw new PictureError('That picture is too large. Use a file under 60 MB.');
    }
    const asset = await pictureName(file);
    if (!this.#kept.has(asset)) this.#keep(asset, await decode(file, false), new Set());
    const { width, height } = (this.#kept.get(asset) as Kept).raster;
    return { asset, natural: { width, height } };
  }

  /**
   * Puts the pictures of a document back under their names, one after another
   * because each takes a lot of room while it is unpacked. One that is damaged
   * leaves a gap that can be filled again. The document that is still open keeps
   * its pictures and takes no room from these: `tidy` lets go of them once it is
   * closed.
   */
  async restore(files: Iterable<readonly [asset: string, file: Blob]>): Promise<void> {
    const mine = new Set<string>();
    for (const [asset, file] of files) {
      mine.add(asset);
      if (this.#kept.has(asset)) continue;
      try {
        this.#keep(asset, await decode(file, true), mine);
      } catch {
        // The panel of the picture says that it is missing.
      }
    }
  }

  /** Lets go of pictures that nothing needs, for as long as there are too many. */
  tidy(): void {
    this.#makeRoom(0, new Set());
  }

  /** With `mine`, only those count that belong to the document that is being opened. */
  #keep(asset: string, kept: Kept, mine: ReadonlySet<string>): void {
    this.#makeRoom(sizeOf(kept), mine);
    let used = sizeOf(kept);
    for (const [name, one] of this.#kept) {
      if (mine.size === 0 || mine.has(name)) used += sizeOf(one);
    }
    if (used > MOST_KEPT) {
      throw new PictureError('This document holds too many large pictures. Take one out first.');
    }
    this.#kept.set(asset, kept);
  }

  #makeRoom(more: number, mine: ReadonlySet<string>): void {
    let used = more;
    for (const one of this.#kept.values()) used += sizeOf(one);
    if (used <= MOST_KEPT) return;
    const needed = new Set([...this.#needed(), ...mine]);
    for (const [name, one] of [...this.#kept]) {
      if (used <= MOST_KEPT) return;
      if (needed.has(name)) continue;
      this.#kept.delete(name);
      used -= sizeOf(one);
    }
  }
}

const sizeOf = ({ raster }: Kept) => raster.width * raster.height;

/** A name made from what is in the file, so that nothing else can go by it. */
export async function pictureName(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const letters = [...new Uint8Array(digest).subarray(0, 16)].map((byte) =>
    byte.toString(16).padStart(2, '0'),
  );
  return `p-${letters.join('')}`;
}

/** Where a file says how large its picture is. A photograph can have a preview and a profile before it. */
const HEAD = 1_000_000;

/** The pixels of a picture, made smaller if it is larger than this. */
async function pixelsOf(file: Blob, longest: number) {
  const size = pixelsIn(new Uint8Array(await file.slice(0, HEAD).arrayBuffer()));
  if (size && size.width * size.height > MOST_PIXELS) {
    throw new PictureError('That picture has too many pixels. Make it smaller first.');
  }
  let bitmap: ImageBitmap;
  try {
    // Turned the way the camera was held.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new PictureError('That picture could not be read. It may be damaged.');
  }
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new PictureError('This browser has no room for the picture.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const { width, height, data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return { raster: { width, height, data }, canvas, scale };
}

/** Enough to see which colours a picture has. */
const GLANCE = 400;

/** Only looks at a picture. Nothing of it is kept. */
export async function readPicture(file: Blob): Promise<Raster> {
  if (!isPicture(file) || file.size > MOST_BYTES) {
    throw new PictureError('That is not a picture this can read. Use a PNG, JPEG or WebP.');
  }
  return (await pixelsOf(file, GLANCE)).raster;
}

async function decode(file: Blob, own: boolean): Promise<Kept> {
  const { raster, canvas, scale } = await pixelsOf(file, LONGEST);
  // One that was saved before is not compressed a second time.
  if (own && scale === 1) return withFile(raster, file);
  const type = isSolid(raster) ? 'image/jpeg' : 'image/png';
  const saved = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.94));
  if (!saved) throw new PictureError('This browser has no room for the picture.');
  if (type !== 'image/jpeg') return withFile(raster, saved);
  // Chromium and WebKit add a profile of 500 bytes that says nothing new.
  const plain = withoutProfile(new Uint8Array(await saved.arrayBuffer()));
  return withFile(raster, new Blob([plain], { type }));
}

/** Lets an SVG or a PDF take the file as it is, where any program shows it as this one does. */
async function withFile(raster: Raster, file: Blob): Promise<Kept> {
  if (file.type !== 'image/jpeg') return { raster, file };
  const jpeg = new Uint8Array(await file.arrayBuffer());
  const { width, height } = raster;
  return { raster: isPlainJpeg(jpeg, width, height) ? { ...raster, jpeg } : raster, file };
}

function isSolid({ data }: Raster): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
  return true;
}
