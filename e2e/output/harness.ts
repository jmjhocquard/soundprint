import { drawScene } from '../../src/output/canvas.ts';
import { toPdf } from '../../src/output/pdf.ts';
import { toPng } from '../../src/output/png.ts';
import { toSvg } from '../../src/output/svg.ts';
import { SCENES, testPicture } from './scenes.ts';

/** Runs in the page. Every output is brought to the same pixels and compared with the canvas. */

const raster = testPicture();
const pictures = (asset: string) => (asset === 'test' ? raster : undefined);
const options = { ground: true, bleed: false, pictures };

function canvas(size: number) {
  const made = new OffscreenCanvas(size, size);
  const context = made.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no canvas');
  return { made, context };
}

function draw(name: string, size: number) {
  const scene = SCENES[name]?.();
  if (!scene) throw new Error(`no scene ${name}`);
  const { made, context } = canvas(size);
  const scale = size / scene.width;
  drawScene(context, scene, [scale, 0, 0, scale, 0, 0], options);
  return { scene, made, pixels: context.getImageData(0, 0, size, size).data };
}

async function pixelsOf(file: Blob, size: number) {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  await image.decode();
  const { made, context } = canvas(size);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, size, size);
  URL.revokeObjectURL(image.src);
  return { made, pixels: context.getImageData(0, 0, size, size).data };
}

/**
 * Edges are softened differently everywhere, so a pixel is compared with the
 * nearest of its neighbours. `far` is the share of pixels that are clearly
 * another colour even so, `mean` the difference over all of them.
 */
function compare(a: Uint8ClampedArray, b: Uint8ClampedArray, size: number) {
  let [far, total] = [0, 0];
  const other = (i: number, j: number) =>
    Math.max(
      Math.abs((a[i] as number) - (b[j] as number)),
      Math.abs((a[i + 1] as number) - (b[j + 1] as number)),
      Math.abs((a[i + 2] as number) - (b[j + 2] as number)),
    );
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const i = (y * size + x) * 4;
      let least = other(i, i);
      total += least;
      for (let dy = -1; least > 12 && dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          least = Math.min(least, other(i, i + (dy * size + dx) * 4));
        }
      }
      if (least > 12) far++;
    }
  }
  const count = (size - 2) ** 2;
  return { far: far / count, mean: total / count };
}

const text = async (file: Blob) => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let out = '';
  for (const byte of bytes) out += String.fromCharCode(byte);
  return btoa(out);
};
const blob = (base64: string, type: string) =>
  new Blob([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))], { type });

const harness = {
  names: Object.keys(SCENES),
  async svg(name: string, size: number) {
    const { scene, pixels } = draw(name, size);
    const written = await toSvg(scene, { ...options, unit: 'px' });
    const drawn = await pixelsOf(new Blob([written], { type: 'image/svg+xml' }), size);
    return { ...compare(pixels, drawn.pixels, size), written };
  },
  async png(name: string, size: number) {
    const { scene, pixels } = draw(name, size);
    const file = await toPng(scene, { ...options, longest: size });
    return {
      ...compare(pixels, (await pixelsOf(file, size)).pixels, size),
      file: await text(file),
    };
  },
  async pdf(name: string) {
    const scene = SCENES[name]?.();
    if (!scene) throw new Error(`no scene ${name}`);
    return text(await toPdf(scene, { ...options, marks: false }));
  },
  /** Compares with what another program made of a file. */
  async file(name: string, size: number, base64: string) {
    const { pixels } = draw(name, size);
    const drawn = await pixelsOf(blob(base64, 'image/png'), size);
    return compare(pixels, drawn.pixels, size);
  },
  async picture(name: string, size: number) {
    return text(await draw(name, size).made.convertToBlob());
  },
};

export type Harness = typeof harness;
(globalThis as unknown as { harness: Harness }).harness = harness;
