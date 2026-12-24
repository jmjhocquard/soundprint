import { describe, expect, it } from 'vitest';
import { FAMILIES, type FamilyId } from '../src/art/families.ts';
import { generate } from '../src/art/generate.ts';
import type { Box, Layer } from '../src/art/geometry.ts';
import { threeInks } from '../src/art/inks.ts';
import { INK_MODES } from '../src/art/types.ts';
import { PRESETS } from '../src/sheet/presets.ts';
import { demoMap } from './support/sounds.ts';

/** How many units of artwork make one line unit, wherever the artwork ends up. */
const UNIT = 3;

/** Frames as 1.1 had them on its sheets: tall, wide and exactly square. */
const FRAMES: { name: string; box: Box; unit: number }[] = [
  { name: 'tall', box: { x: 100, y: 150, width: 2200, height: 2300 }, unit: 2.4 },
  { name: 'wide', box: { x: 211.2, y: 96.7, width: 3100, height: 1240 }, unit: 2.4 },
  { name: 'square', box: { x: 144, y: 144, width: 2112, height: 2112 }, unit: 2.4 },
];

const structure = (layers: readonly Layer[]) =>
  layers.map((layer) => ({
    kind: layer.kind,
    ink: layer.ink,
    marks: layer.times.length,
    points: layer.points.length,
  }));

/** The largest difference between two lists, and where it is. */
function furthest(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  map: (n: number, i: number) => number,
) {
  let most = 0;
  for (let i = 0; i < a.length; i++) {
    most = Math.max(most, Math.abs((a[i] as number) - map(b[i] as number, i)));
  }
  return most;
}

/**
 * Artwork is generated with its frame at the origin and put in place by a
 * matrix, so it may not know where it is or how large it will be printed.
 */
describe('artwork at the origin of its own frame', () => {
  for (const family of FAMILIES) {
    for (const form of family.forms) {
      it(`${family.id} ${form.id}`, () => {
        const look = PRESETS.find(
          (preset) => preset.look.family === family.id && preset.look.form === form.id,
        )?.look;
        if (!look) throw new Error(`No preset shows ${family.id} ${form.id}.`);
        for (const { name, box, unit } of FRAMES) {
          for (const { id: inks } of INK_MODES) {
            const request = {
              family: family.id as FamilyId,
              form: form.id,
              params: look.params,
              inks: threeInks(inks),
              reading: look.reading,
              seed: 3,
              range: { from: 0, to: 1 },
            };
            const scale = UNIT / unit;
            const placed = generate(demoMap('ballast'), { ...request, box, unit });
            const own = generate(demoMap('ballast'), {
              ...request,
              box: { x: 0, y: 0, width: box.width * scale, height: box.height * scale },
              unit: UNIT,
              offset: {
                x: box.x / Math.min(box.width, box.height),
                y: box.y / Math.min(box.width, box.height),
              },
            });
            const at = `${name} ${inks}`;
            expect(structure(own), at).toEqual(structure(placed));
            placed.forEach((layer, i) => {
              const other = own[i] as Layer;
              const place = (n: number, j: number) => n / scale + (j % 2 ? box.y : box.x);
              expect(furthest(layer.points, other.points, place), `${at} points`).toBeLessThan(
                0.01,
              );
              expect(
                furthest(layer.times, other.times, (n) => n),
                `${at} times`,
              ).toBeLessThan(1e-5);
              if (layer.kind !== 'dots' && other.kind !== 'dots') {
                expect(other.starts, `${at} starts`).toEqual(layer.starts);
              }
              const sizes = (l: Layer) =>
                l.kind === 'dots' ? l.radii : l.kind === 'lines' ? l.widths : [];
              const size = furthest(sizes(layer), sizes(other), (n) => n / scale);
              expect(size, `${at} sizes`).toBeLessThan(0.002);
            });
          }
        }
      }, 60_000);
    }
  }
});
