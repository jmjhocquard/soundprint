import { describe, expect, it } from 'vitest';
import { ALL_FAMILIES } from '../src/art/families.ts';
import { type ArtRequest, generate } from '../src/art/generate.ts';
import { evenOut } from '../src/art/passage.ts';
import { settingOf } from '../src/art/types.ts';
import { varied } from '../src/art/vary.ts';
import { readDocText } from '../src/doc/read.ts';
import type { ArtObject, Doc } from '../src/doc/types.ts';
import { setForm, setReading } from '../src/editor/artwork.ts';
import { startOf } from '../src/editor/make.ts';
import { PRESETS } from '../src/editor/presets.ts';
import { openingDoc } from '../src/studio/start.ts';
import { demoMap } from './support/sounds.ts';

const artOf = (doc: Doc) => doc.objects.find(({ kind }) => kind === 'art') as ArtObject;
const wear = (id: string) => {
  const preset = PRESETS.find((one) => one.id === id);
  if (!preset) throw new Error(`No preset ${id}`);
  return artOf(preset.apply(openingDoc()));
};
const draw = ({ family, form, params, reading }: ArtObject, other: Partial<ArtRequest> = {}) =>
  generate(demoMap('ballast'), {
    ...{ family, form, params, reading, seed: 0, unit: 1 },
    ...{ inks: { by: 'one', steps: 1, ramp: false }, range: { from: 0, to: 1 } },
    box: { x: 0, y: 0, width: 800, height: 1000 },
    ...other,
  });

describe('evening out', () => {
  it('lifts a quiet stretch and leaves the loudest as it is', () => {
    const loud = Float32Array.from({ length: 300 }, (_, i) => (i > 100 && i < 200 ? 0.25 : 1));
    const values = Float32Array.from(loud);
    evenOut(values, 300, 1);
    expect(values[20]).toBeCloseTo(1, 5);
    expect(values[150]).toBeCloseTo(1, 5);
    const half = Float32Array.from(loud);
    evenOut(half, 300, 0.5);
    expect(half[150]).toBeCloseTo(0.5, 5);
  });

  it('keeps silence silent and lifts background only so far', () => {
    const silent = new Float32Array(50);
    evenOut(silent, 50, 1);
    expect([...silent]).toEqual([...new Float32Array(50)]);
    const hiss = Float32Array.from({ length: 300 }, (_, i) => (i > 100 && i < 200 ? 0.001 : 1));
    evenOut(hiss, 300, 1);
    expect(hiss[150]).toBeLessThan(0.01);
  });

  it('is only written down when there is some', () => {
    const plain = artOf(openingDoc());
    expect(setReading(plain, { even: 0.4 }).reading.even).toBe(0.4);
    expect('even' in setReading(setReading(plain, { even: 0.4 }), { even: 0 }).reading).toBe(false);
    const other = setForm(setReading(plain, { even: 0.4 }), 'registers');
    expect(other.reading.even).toBe(0.4);
  });
});

describe('the way time runs', () => {
  const before = artOf(openingDoc());
  const { params, reading } = startOf('raster', 'halftone');
  const { way: _, ...old } = params;
  const screen: ArtObject = { ...before, family: 'raster', form: 'halftone', params: old, reading };

  it('is across on a sheet that does not say', () => {
    expect(params.way).toBe(0);
    expect(draw(screen)).toEqual(draw({ ...screen, params: { ...old, way: 0 } }));
    const doc: Doc = { ...openingDoc(), objects: [screen] };
    const again = readDocText(JSON.stringify(doc));
    if (!again.ok) throw new Error(again.reason);
    expect(again.notes).toEqual([]);
    expect(artOf(again.doc).params).toEqual(old);
  });

  it('stays inside the frame, and lays a disc round its middle', () => {
    for (const form of ['halftone', 'engraving']) {
      for (const way of [1, 2]) {
        for (const strips of [1, 4]) {
          const layers = draw({ ...screen, form, params: { ...old, way, strips } });
          expect(layers.length).toBeGreaterThan(0);
          let [far, left, top, right, bottom] = [0, 800, 1000, 0, 0];
          for (const { points } of layers) {
            for (let i = 0; i < points.length; i += 2) {
              const [x, y] = [points[i] as number, points[i + 1] as number];
              expect(Number.isFinite(x + y)).toBe(true);
              far = Math.max(far, Math.hypot(x - 400, y - 500));
              [left, right] = [Math.min(left, x), Math.max(right, x)];
              [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
            }
          }
          expect(Math.min(left, top)).toBeGreaterThan(-12);
          expect(right).toBeLessThan(812);
          expect(bottom).toBeLessThan(1012);
          if (way === 2) expect(far).toBeLessThan(412);
        }
      }
    }
  });

  it('is left alone by variations, on old sheets too', () => {
    const family = ALL_FAMILIES.find(({ id }) => id === 'raster');
    const specs = family?.params ?? [];
    for (let seed = 1; seed < 30; seed++) {
      expect('way' in varied(old, specs, 'halftone', seed)).toBe(false);
      expect(varied({ ...old, way: 2 }, specs, 'halftone', seed).way).toBe(2);
    }
    const way = specs.find(({ id }) => id === 'way');
    expect(way && settingOf(old, way)).toBe(0);
  });
});

describe('presets that stood up as two slabs', () => {
  it('run round a disc, lean or show the break', () => {
    expect(wear('screenprint').params.way).toBe(2);
    expect(wear('burin').params.way).toBe(2);
    expect(wear('longshore').params.lean).toBeLessThan(-30);
    for (const id of ['headland', 'longshore', 'burin', 'survey', 'undertow']) {
      expect(wear(id).reading.even, id).toBeGreaterThan(0.5);
    }
    for (const id of ['murmur', 'magenta-choir', 'night-spectrum']) {
      expect(wear(id).reading.even, id).toBe(1);
    }
  });
});
