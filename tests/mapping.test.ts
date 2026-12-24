import { describe, expect, it } from 'vitest';
import { FAMILIES, type FamilyId } from '../src/art/families.ts';
import { FEATURE_IDS, FEATURES } from '../src/art/features.ts';
import { type ArtRequest, generate } from '../src/art/generate.ts';
import { type InkPlan, inksOf, threeInks } from '../src/art/inks.ts';
import { follow, type Mapping, newMapping } from '../src/art/mapping.ts';
import { MARK_TARGETS } from '../src/art/marks.ts';
import { Passage } from '../src/art/passage.ts';
import { isLive } from '../src/art/types.ts';
import { PRESETS } from '../src/sheet/presets.ts';
import { DEMO_IDS, demoMap, silentMap } from './support/sounds.ts';

const whole = { from: 0, to: 1 };
const times = Array.from({ length: 200 }, (_, i) => i / 199);
const values = (mapping: Partial<Mapping>, map = demoMap('ballast')) =>
  times.map(follow({ ...newMapping('loudness', 'x'), ...mapping }, new Passage(map, whole)));

describe('features', () => {
  it('stay between 0 and 1 for every sound, silence included', () => {
    for (const map of [...DEMO_IDS.map(demoMap), silentMap()]) {
      for (const id of FEATURE_IDS) {
        const read = FEATURES[id].read(new Passage(map, { from: 0.1, to: 0.35 }));
        for (const time of [-1, ...times, 2]) {
          const value = read(time);
          expect(value >= 0 && value <= 1, `${id} at ${time}: ${value}`).toBe(true);
        }
      }
    }
  });
});

describe('a mapping', () => {
  it('turns one range into another and holds outside it', () => {
    const line = values({ from: 'progress', smooth: 0, input: [0.25, 0.75], output: [0.2, 0.6] });
    expect(line[0]).toBeCloseTo(0.2);
    expect(line[100]).toBeCloseTo(0.4, 1);
    expect(line.at(-1)).toBeCloseTo(0.6);
  });

  it('inverts, bends, steps and switches', () => {
    const rise = { from: 'progress', smooth: 0 } as const;
    expect(values({ ...rise, invert: true })[0]).toBeCloseTo(1, 2);
    expect(values({ ...rise, curve: 1 })[100]).toBeCloseTo(0.5 ** 4, 1);
    expect(values({ ...rise, curve: -1 })[100]).toBeGreaterThan(0.8);
    const stepped = new Set(values({ ...rise, steps: 3 }).map((v) => v.toFixed(2)));
    expect([...stepped].filter((v) => ['0.00', '0.50', '1.00'].includes(v))).toHaveLength(3);
    const gate = values({ ...rise, input: [0.5, 0.5] });
    expect([gate[20], gate[180]]).toEqual([0, 1]);
    expect(values({ ...rise, threshold: 0.6 })[100]).toBe(0);
  });

  it('joins two measurements', () => {
    const [a, b] = [values({ smooth: 0 }), values({ from: 'high', smooth: 0 })];
    const least = values({ smooth: 0, with: { from: 'high', how: 'least' } });
    least.forEach((value, i) => {
      expect(value).toBeLessThanOrEqual(Math.max(a[i] as number, b[i] as number) + 1e-6);
    });
    const none = values({ smooth: 0, with: { from: 'loudness', how: 'minus' } });
    expect(Math.max(...none)).toBe(0);
  });

  it('never gives anything but finite numbers', () => {
    for (const map of [silentMap(), demoMap('glasswork')]) {
      const odd = { input: [1, 0], curve: 9, steps: 1.4, smooth: 1, threshold: 2 } as const;
      expect(values({ ...odd }, map).every(Number.isFinite)).toBe(true);
    }
  });
});

describe('inks', () => {
  const passage = () => new Passage(demoMap('ballast'), whole);
  const marks = times.flatMap((time) =>
    [0, 0.2, 0.36, 0.66, 0.9, 1].map((level) => ({ time, level, pitch: level })),
  );

  it('stay inside the plan', () => {
    for (const by of ['one', 'pitch', 'level', 'section', 'time', ...FEATURE_IDS] as const) {
      for (const steps of [1, 2, 3, 5, 16]) {
        for (const ramp of [false, true]) {
          const inks = inksOf({ by, steps, ramp }, passage());
          const used = [...marks.map(inks.of), ...times.map((_, i) => inks.turn(i))];
          const label = `${by} ${steps} ${ramp}`;
          expect(
            used.every((ink) => Number.isInteger(ink) && ink >= 0 && ink < steps),
            label,
          ).toBe(true);
          if (by === 'one' || steps === 1) expect(new Set(used), label).toEqual(new Set([0]));
        }
      }
    }
  });

  it('follow a gradient in order', () => {
    const inks = inksOf({ by: 'level', steps: 8, ramp: true }, passage());
    const used = times.map((level) => inks.of({ time: 0, pitch: 0, level }));
    expect(used).toEqual([...used].sort((a, b) => a - b));
    expect(new Set(used).size).toBe(8);
  });
});

/** Every form with the settings of a preset that shows it. */
const SHOWN = FAMILIES.flatMap((family) =>
  family.forms.map((form) => {
    const look = PRESETS.find(
      (preset) => preset.look.family === family.id && preset.look.form === form.id,
    )?.look;
    if (!look) throw new Error(`No preset shows ${family.id} ${form.id}.`);
    const request: ArtRequest = {
      family: family.id as FamilyId,
      form: form.id,
      params: look.params,
      inks: threeInks('one'),
      reading: look.reading,
      seed: 0,
      range: whole,
      box: { x: 0, y: 0, width: 3000, height: 3000 },
      unit: 3,
    };
    return { family, form, request };
  }),
);

describe('steering', () => {
  it('works for every parameter that offers it', () => {
    let offered = 0;
    for (const { family, form, request } of SHOWN) {
      const still = JSON.stringify(generate(demoMap('ballast'), request).map(summary));
      for (const spec of family.params) {
        if (!isLive(spec, form.id)) continue;
        offered++;
        const mappings = [newMapping('loudness', spec.id)];
        const moved = generate(demoMap('ballast'), { ...request, mappings });
        const label = `${family.id} ${form.id} ${spec.id}`;
        expect(JSON.stringify(moved.map(summary)), label).not.toBe(still);
        expect(
          moved.every((layer) => layer.points.every(Number.isFinite)),
          label,
        ).toBe(true);
      }
      for (const target of form.marks ?? []) {
        offered++;
        const mappings = [newMapping('loudness', target)];
        const moved = generate(demoMap('ballast'), { ...request, mappings });
        const label = `${family.id} ${form.id} ${target}`;
        expect(JSON.stringify(moved.map(summary)), label).not.toBe(still);
      }
    }
    expect(offered).toBeGreaterThan(20);
  });

  it('leaves the drawing alone when nothing is offered', () => {
    const { request } = SHOWN[0] as (typeof SHOWN)[number];
    const plain = generate(demoMap('ballast'), request);
    const mappings = [
      newMapping('loudness', 'rows'),
      newMapping('loudness', 'nothing'),
      { ...newMapping('loudness', 'mark.weight'), off: true },
    ];
    expect(generate(demoMap('ballast'), { ...request, mappings })).toEqual(plain);
  });

  it('cuts opacity into few layers and drops marks the same way each time', () => {
    const { request } = SHOWN.find(({ form }) => form.id === 'halftone') as (typeof SHOWN)[number];
    const mappings = [newMapping('progress', 'mark.opacity'), newMapping('high', 'mark.density')];
    const once = generate(demoMap('ballast'), { ...request, mappings });
    expect(once.length).toBeLessThanOrEqual(12);
    expect(once.length).toBeGreaterThan(6);
    expect(once.every(({ alpha = 1 }) => alpha > 0 && alpha <= 1)).toBe(true);
    expect(generate(demoMap('ballast'), { ...request, mappings })).toEqual(once);
  });

  it('names every target', () => {
    for (const { min, max, name } of Object.values(MARK_TARGETS)) {
      expect(max).toBeGreaterThan(min);
      expect(name).toBeTruthy();
    }
  });
});

const plan: InkPlan = threeInks('pitch');
it('has the three inks of 1.x', () => expect(plan).toEqual({ by: 'pitch', steps: 3, ramp: false }));

function summary(layer: ReturnType<typeof generate>[number]) {
  let sum = 0;
  for (const value of layer.points) sum += value;
  const sizes = layer.kind === 'dots' ? layer.radii : layer.kind === 'lines' ? layer.widths : [];
  let size = 0;
  for (const value of sizes) size += value;
  return [layer.kind, layer.ink, layer.alpha ?? 1, layer.times.length, sum, size];
}
