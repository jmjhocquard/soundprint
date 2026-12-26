import { abortable } from '../audio/abortable.ts';
import type { Scene } from '../scene/types.ts';
import { withDensity } from './jpeg.ts';
import { pauses } from './pause.ts';
import { CanvasError, type PngOptions, painter } from './png.ts';

/** Smaller files that lose a little, packed by the browser. */
export type PhotoKind = 'jpeg' | 'webp';

export interface PhotoOptions extends PngOptions {
  kind: PhotoKind;
  /** From 0 to 1. */
  quality: number;
}

const able = new Map<PhotoKind, Promise<boolean>>();

/** Whether this browser can write such files. One that cannot hands over a PNG and says nothing. */
export function canPack(kind: PhotoKind): Promise<boolean> {
  let answer = able.get(kind);
  if (!answer) {
    answer = (async () => {
      const type = `image/${kind}`;
      const canvas = new OffscreenCanvas(1, 1);
      canvas.getContext('2d');
      return (await canvas.convertToBlob({ type })).type === type;
    })().catch(() => false);
    able.set(kind, answer);
  }
  return answer;
}

/** Draws a scene at print size. All of it has to fit on one canvas, unlike a PNG. */
export async function toPhoto(scene: Scene, options: PhotoOptions): Promise<Blob> {
  const { kind, quality, signal, onStep } = options;
  const type = `image/${kind}`;
  const paint = painter(scene, options);
  const { width, height, scale, band } = paint;
  const canvas = new OffscreenCanvas(width, height);
  const breathe = pauses(signal);
  try {
    // A JPEG has no transparency. Where there is no paper it is white.
    const solid = kind === 'jpeg';
    const context = canvas.getContext('2d', { alpha: !solid, willReadFrequently: true });
    if (!context) throw new CanvasError('This browser did not provide a canvas to draw on.');
    context.fillStyle = '#ffffff';
    if (solid) context.fillRect(0, 0, width, height);
    // A canvas that is too large takes every order and stays empty.
    context.fillRect(width - 1, height - 1, 1, 1);
    if (context.getImageData(width - 1, height - 1, 1, 1).data[0] !== 255) {
      throw new CanvasError('This browser cannot draw a picture that large.');
    }
    if (!solid) context.clearRect(width - 1, height - 1, 1, 1);
    for (let top = 0; top < height; top += band) {
      await breathe();
      onStep?.(top / height);
      const count = Math.min(band, height - top);
      context.drawImage(paint.draw(top), 0, 0, width, count, 0, top, width, count);
    }
    await breathe();
    onStep?.(1);
    // Packing a large WebP takes the browser half a minute, and it cannot be told to stop.
    const packing = canvas.convertToBlob({ type, quality });
    const file = await (signal ? abortable(packing, signal) : packing);
    if (file.type !== type) {
      throw new CanvasError(`This browser cannot write ${kind === 'jpeg' ? 'JPEG' : 'WebP'}.`);
    }
    if (!solid) return file;
    const bytes = new Uint8Array(await file.arrayBuffer());
    return new Blob([withDensity(bytes, scale * 25.4)], { type });
  } finally {
    // Gives the pixel memory back now.
    paint.done();
    canvas.width = 0;
  }
}
