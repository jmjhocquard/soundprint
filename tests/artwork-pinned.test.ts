import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { FAMILIES, type FamilyId } from '../src/art/families.ts';
import { generate } from '../src/art/generate.ts';
import type { Layer } from '../src/art/geometry.ts';
import { threeInks } from '../src/art/inks.ts';
import { INK_MODES } from '../src/art/types.ts';
import { PRESETS } from '../src/sheet/presets.ts';
import { demoMap } from './support/sounds.ts';

/** Every number a renderer reads, and which ink and kind of mark it belongs to. */
function fingerprint(layers: readonly Layer[]): string {
  const hash = createHash('sha256');
  for (const layer of layers) {
    const { kind, ink } = layer;
    const flags =
      kind === 'lines'
        ? [layer.smooth, layer.closed]
        : kind === 'shapes'
          ? [layer.smooth, layer.compound]
          : [];
    hash.update(JSON.stringify([kind, ink, ...flags, layer.times.length]));
    const arrays =
      kind === 'dots'
        ? [layer.points, layer.radii, layer.times]
        : kind === 'lines'
          ? [layer.points, layer.starts, layer.widths, layer.times]
          : [layer.points, layer.starts, layer.times];
    for (const { buffer, byteOffset, byteLength } of arrays) {
      hash.update(new Uint8Array(buffer, byteOffset, byteLength));
    }
  }
  return hash.digest('hex').slice(0, 20);
}

const CASES = [
  { sound: 'ballast', seed: 0, range: { from: 0, to: 1 } },
  { sound: 'glasswork', seed: 7, range: { from: 0.18, to: 0.71 } },
] as const;

/**
 * The marks of 1.1.0, bit for bit. A change to how families are called must
 * leave this file alone. A change to what one draws updates it on purpose.
 */
it('draws exactly what 1.1.0 drew', async () => {
  const rows: string[] = [];
  for (const family of FAMILIES) {
    for (const form of family.forms) {
      const look = PRESETS.find(
        (preset) => preset.look.family === family.id && preset.look.form === form.id,
      )?.look;
      if (!look) throw new Error(`No preset shows ${family.id} ${form.id}.`);
      for (const { id: inks } of INK_MODES) {
        for (const { sound, seed, range } of CASES) {
          const layers = generate(demoMap(sound), {
            family: family.id as FamilyId,
            form: form.id,
            params: look.params,
            inks: threeInks(inks),
            reading: look.reading,
            seed,
            range,
            box: { x: 100, y: 150, width: 2200, height: 2300 },
            unit: 2.4,
          });
          const marks = layers.reduce((sum, { times }) => sum + times.length, 0);
          rows.push([family.id, form.id, inks, sound, seed, marks, fingerprint(layers)].join(' '));
        }
      }
    }
  }
  await expect(`${rows.join('\n')}\n`).toMatchFileSnapshot('fixtures/artwork-1.1.txt');
}, 120_000);
