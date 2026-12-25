import { isPlainJpeg } from '../output/jpeg.ts';
import type { Raster } from '../output/rasters.ts';

/** Said to a person as it stands. */
export class PictureError extends Error {
  override name = 'PictureError';
}

/** Pixels of the longer side that are kept. That is 300 dpi on a sheet of 34 cm. */
const LONGEST = 4000;
const MOST_BYTES = 60_000_000;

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
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const asset = `p-${[...new Uint8Array(digest).subarray(0, 16)]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')}`;
    if (!this.#kept.has(asset)) this.#kept.set(asset, await decode(file, false));
    const { width, height } = (this.#kept.get(asset) as Kept).raster;
    return { asset, natural: { width, height } };
  }

  /** Puts a picture that came with a document back under its name. */
  async restore(asset: string, file: Blob): Promise<void> {
    if (!this.#kept.has(asset)) this.#kept.set(asset, await decode(file, true));
  }
}

/** The pixels of a picture, made smaller if it is larger than this. */
async function pixelsOf(file: Blob, longest: number) {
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
  return withFile(raster, saved);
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
