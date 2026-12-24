import type { Sheet } from '../sheet/model.ts';
import { drawSheet } from './canvas.ts';

export const PNG_SIZES = [2000, 4000, 6000] as const;
export type PngSize = (typeof PNG_SIZES)[number];

/** Pixel dimensions with the longest side set to `longest`. */
export function pixelSize(sheet: Pick<Sheet, 'width' | 'height'>, longest: number) {
  const scale = longest / Math.max(sheet.width, sheet.height);
  return { width: Math.round(sheet.width * scale), height: Math.round(sheet.height * scale) };
}

export class CanvasLimitError extends Error {
  override name = 'CanvasLimitError';
}

/** Draws the same marks the preview shows, at print size. */
export async function toPng(
  sheet: Sheet,
  longest: PngSize,
  options: { paper: boolean },
): Promise<Blob> {
  const { width, height } = pixelSize(sheet, longest);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new CanvasLimitError('This browser did not provide a canvas to draw on.');
    // Past its limit a browser hands back a canvas that silently stays blank.
    context.fillRect(width - 1, height - 1, 1, 1);
    if (context.getImageData(width - 1, height - 1, 1, 1).data[3] !== 255) {
      throw new CanvasLimitError('The canvas is larger than this browser allows.');
    }
    context.clearRect(0, 0, width, height);
    context.scale(width / sheet.width, height / sheet.height);
    drawSheet(context, sheet, options);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(new CanvasLimitError('The browser could not encode the PNG.')),
        'image/png',
      );
    });
  } finally {
    // Frees the pixel memory now instead of at the next garbage collection.
    canvas.width = 0;
    canvas.height = 0;
  }
}
