import { type Composition, FALLBACK_FONTS } from '../poster/model.ts';

export const PNG_SIZES = [1200, 2000, 3000] as const;
export type PngSize = (typeof PNG_SIZES)[number];

/** Pixel dimensions with the longest side set to `longest`. */
export function pixelSize(poster: Pick<Composition, 'width' | 'height'>, longest: number) {
  const scale = longest / Math.max(poster.width, poster.height);
  return { width: Math.round(poster.width * scale), height: Math.round(poster.height * scale) };
}

/** Draws the same node list the SVG uses, straight to a canvas. */
export async function toPng(poster: Composition, longest: PngSize): Promise<Blob> {
  const { width, height } = pixelSize(poster, longest);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser did not provide a canvas to draw on.');
    draw(context, poster, width / poster.width, height / poster.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(new Error('The browser could not encode the PNG.')),
        'image/png',
      );
    });
  } finally {
    // Frees the pixel memory now instead of at the next garbage collection.
    canvas.width = 0;
    canvas.height = 0;
  }
}

function draw(
  context: CanvasRenderingContext2D,
  poster: Composition,
  scaleX: number,
  scaleY: number,
): void {
  context.scale(scaleX, scaleY);
  context.fillStyle = poster.background;
  context.fillRect(0, 0, poster.width, poster.height);
  for (const node of poster.nodes) {
    context.fillStyle = node.fill;
    if (node.kind === 'path') context.fill(new Path2D(node.d));
    else if (node.kind === 'rect') context.fillRect(node.x, node.y, node.width, node.height);
    else {
      context.save();
      context.transform(...node.matrix);
      const { family, weight } = FALLBACK_FONTS[node.face];
      context.font = `${weight} ${node.size}px ${family}`;
      const natural = context.measureText(node.text).width;
      if (natural > 0) context.scale(node.width / natural, 1);
      context.fillText(node.text, 0, 0);
      context.restore();
    }
  }
}
