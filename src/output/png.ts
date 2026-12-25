import type { Scene } from '../scene/types.ts';
import { type Context, drawScene } from './canvas.ts';
import { pauses, type Waiting } from './pause.ts';
import type { Pictures, Raster } from './rasters.ts';
import { sheetBounds } from './trace.ts';

/**
 * Our own PNG writer. It takes a picture a few rows at a time, so a large
 * print does not depend on how large a canvas a browser allows, and it notes
 * the real size of the sheet, which `toBlob` leaves out.
 */
export interface PngSource extends Waiting {
  width: number;
  height: number;
  /** Leaves the alpha channel out. */
  opaque: boolean;
  /** Pixels to the metre. */
  density?: number | undefined;
  /** How many rows are asked for at once. */
  band: number;
  /** Red, green, blue and alpha of some rows, not premultiplied. */
  rows(top: number, count: number): Uint8ClampedArray;
}

const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let value = n;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

/** The checksum of PNG and ZIP. Give the last result to go on with more bytes. */
export function crcOf(bytes: Uint8Array, before = 0): number {
  let crc = ~before;
  for (const byte of bytes) crc = (CRC[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  return ~crc >>> 0;
}

function chunk(name: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = name.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(data.length + 8, crcOf(out.subarray(4, data.length + 8)));
  return out;
}

export async function encodePng(source: PngSource): Promise<Blob> {
  const { width, height, opaque, density, band, rows, signal, onStep } = source;
  const breathe = pauses(signal);
  const size = opaque ? 3 : 4;
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  head.set([8, opaque ? 2 : 6, 0, 0, 0], 8);
  // The colours are sRGB, meant to be shown as they are.
  const parts: BlobPart[] = [SIGNATURE, chunk('IHDR', head), chunk('sRGB', Uint8Array.of(0))];
  if (density) {
    const physical = new Uint8Array(9);
    const at = new DataView(physical.buffer);
    at.setUint32(0, Math.round(density));
    at.setUint32(4, Math.round(density));
    physical[8] = 1;
    parts.push(chunk('pHYs', physical));
  }

  const deflate = new CompressionStream('deflate');
  const reader = deflate.readable.getReader();
  const packed = (async () => {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      parts.push(chunk('IDAT', next.value));
    }
  })();
  const writer = deflate.writable.getWriter();
  const write = async () => {
    const line = width * size;
    let above = new Uint8Array(line);
    let here = new Uint8Array(line);
    for (let top = 0; top < height; top += band) {
      await breathe();
      onStep?.(top / height);
      const count = Math.min(band, height - top);
      const pixels = rows(top, count);
      const out = new Uint8Array(count * (line + 1));
      for (let row = 0; row < count; row++) {
        // A band of a large sheet takes a second to pack. A press on Stop should not wait for that.
        if (row % 16 === 0) await breathe();
        for (let from = row * width * 4, to = 0; to < line; from += 4, to += size) {
          here[to] = pixels[from] as number;
          here[to + 1] = pixels[from + 1] as number;
          here[to + 2] = pixels[from + 2] as number;
          if (!opaque) here[to + 3] = pixels[from + 3] as number;
        }
        filter(here, above, size, out, row * (line + 1));
        [here, above] = [above, here];
      }
      await writer.write(out);
    }
    await writer.close();
  };
  try {
    await Promise.all([write(), packed]);
  } catch (error) {
    // Either side may have failed. The other one must not wait for ever.
    await Promise.allSettled([writer.abort(error), reader.cancel(error)]);
    throw error;
  }
  parts.push(chunk('IEND', new Uint8Array(0)));
  return new Blob(parts, { type: 'image/png' });
}

/** Writes a row as differences from the pixel before or the row above, whichever is smaller. */
function filter(
  row: Uint8Array,
  above: Uint8Array,
  size: number,
  out: Uint8Array,
  at: number,
): void {
  let [before, up] = [0, 0];
  for (let i = 0; i < row.length; i++) {
    const value = row[i] as number;
    const a = (value - (i < size ? 0 : (row[i - size] as number))) & 0xff;
    const b = (value - (above[i] as number)) & 0xff;
    before += a < 128 ? a : 256 - a;
    up += b < 128 ? b : 256 - b;
  }
  const useUp = up <= before;
  out[at] = useUp ? 2 : 1;
  for (let i = 0; i < row.length; i++) {
    const near = useUp ? (above[i] as number) : i < size ? 0 : (row[i - size] as number);
    out[at + 1 + i] = (row[i] as number) - near;
  }
}

/** A picture as a file, for what embeds one. */
export function rasterPng({ width, height, data }: Raster): Promise<Blob> {
  let opaque = true;
  for (let i = 3; opaque && i < data.length; i += 4) opaque = data[i] === 255;
  const rows = (top: number, count: number) =>
    data.subarray(top * width * 4, (top + count) * width * 4);
  return encodePng({ width, height, opaque, band: 256, rows });
}

export class CanvasError extends Error {
  override name = 'CanvasError';
}

export interface PngOptions extends Waiting {
  /** Of the longer side of what is put out. */
  longest: number;
  ground: boolean;
  bleed: boolean;
  pictures: Pictures;
}

/** Pixels of a scene whose longer side has a given length. */
export function pngSize(scene: Scene, { longest, bleed }: Pick<PngOptions, 'longest' | 'bleed'>) {
  const [left, top, right, bottom] = sheetBounds(scene, bleed);
  const [width, height] = [right - left, bottom - top];
  const scale = longest / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
  };
}

const BAND = 1024;

/** Draws a scene at print size onto one small canvas, a band at a time. */
export function painter(scene: Scene, options: PngOptions) {
  const { width, height, scale } = pngSize(scene, options);
  const [left, top, right, bottom] = sheetBounds(scene, options.bleed);
  // Whole pixels never fit the sheet exactly. Both sides are stretched to them.
  const [sx, sy] = [width / (right - left), height / (bottom - top)];
  const canvas = new OffscreenCanvas(width, Math.min(height, BAND));
  const context: Context | null = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new CanvasError('This browser did not provide a canvas to draw on.');
  // A canvas that is too large, or that finds no memory, takes every order and stays empty.
  context.fillRect(width - 1, canvas.height - 1, 1, 1);
  if (context.getImageData(width - 1, canvas.height - 1, 1, 1).data[3] !== 255) {
    throw new CanvasError('This browser cannot draw a picture that large.');
  }
  const draw = (from: number): OffscreenCanvas => {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, canvas.height);
    drawScene(context, scene, [sx, 0, 0, sy, -left * sx, -top * sy - from], options);
    return canvas;
  };
  return {
    ...{ width, height, scale, band: BAND, draw },
    rows(from: number, count: number): Uint8ClampedArray {
      draw(from);
      return context.getImageData(0, 0, width, count).data;
    },
    /** Gives the pixel memory back now. */
    done(): void {
      canvas.width = 0;
    },
  };
}

export async function toPng(scene: Scene, options: PngOptions): Promise<Blob> {
  const { ground } = scene;
  const opaque =
    options.ground &&
    ground !== null &&
    (ground.type === 'solid' ? ground.alpha >= 1 : ground.stops.every(({ alpha }) => alpha >= 1));
  const { signal, onStep } = options;
  const { width, height, scale, band, rows, done } = painter(scene, options);
  try {
    return await encodePng({
      ...{ width, height, opaque, band, rows, signal, onStep },
      density: scale * 1000,
    });
  } finally {
    done();
  }
}
