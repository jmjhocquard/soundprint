import { describe, expect, it } from 'vitest';
import { ALL_FAMILIES, type FamilyId } from '../src/art/families.ts';
import { type ArtRequest, generate } from '../src/art/generate.ts';
import { type Box, type Layer, pointCount } from '../src/art/geometry.ts';
import { type InkMode, type InkPlan, threeInks } from '../src/art/inks.ts';
import { newMapping } from '../src/art/mapping.ts';
import type { FormSpec } from '../src/art/types.ts';
import { isLive } from '../src/art/types.ts';
import { DEMO_RATE } from '../src/audio/demos.ts';
import { extract } from '../src/audio/extract.ts';
import type { Onset, SoundMap } from '../src/audio/soundmap.ts';
import { DEMO_IDS, demoMap, silentMap } from './support/sounds.ts';
import { renderStudy } from './support/studies.ts';

const IDS = ['wave', 'polar', 'coil', 'ribbon', 'pulse', 'blocks', 'chord', 'diagram'];
const FAMILIES = ALL_FAMILIES.filter(({ id }) => IDS.includes(id));
const UNIT = 3;
const BOXES: Record<string, Box> = {
  tall: { x: 0, y: 0, width: 2400, height: 3600 },
  wide: { x: 0, y: 0, width: 3600, height: 2400 },
  strip: { x: 0, y: 0, width: 700, height: 3500 },
  band: { x: 0, y: 0, width: 3500, height: 700 },
};
const MODES: InkMode[] = ['one', 'pitch', 'level', 'section', 'time'];

const silence = silentMap();
const sounds: [string, SoundMap][] = [
  ...DEMO_IDS.map((id): [string, SoundMap] => [id, demoMap(id)]),
  ['silence', silence],
];

const startOf = (form: FormSpec) => {
  if (!form.start) throw new Error(`${form.id} has no start.`);
  return form.start;
};

const request = (family: string, form: FormSpec, change: Partial<ArtRequest> = {}): ArtRequest => ({
  family: family as FamilyId,
  form: form.id,
  params: startOf(form).params,
  reading: startOf(form).reading,
  inks: threeInks('pitch'),
  seed: 3,
  range: { from: 0, to: 1 },
  box: BOXES.tall as Box,
  unit: UNIT,
  ...change,
});

/** What is wrong with a drawing, or nothing. Quicker than an assertion for every number. */
function faults(layers: readonly Layer[], box: Box): string[] {
  const found = new Set<string>();
  const slack = 0.02;
  const inside = (x: number, y: number, room: number) =>
    x - room >= box.x - slack &&
    y - room >= box.y - slack &&
    x + room <= box.x + box.width + slack &&
    y + room <= box.y + box.height + slack;
  for (const layer of layers) {
    if (!layer.points.every(Number.isFinite)) found.add('a point is not a number');
    if (!layer.times.every((t) => t >= 0 && t <= 1)) found.add('a time is outside 0 to 1');
    if (layer.kind === 'lines' && !layer.widths.every((w) => w > 0 && Number.isFinite(w))) {
      found.add('a width is not above zero');
    }
    if (layer.kind === 'dots' && !layer.radii.every((r) => r > 0 && Number.isFinite(r))) {
      found.add('a radius is not above zero');
    }
    for (let mark = 0; mark < layer.times.length; mark++) {
      const [from, to] =
        layer.kind === 'dots'
          ? [mark, mark + 1]
          : [layer.starts[mark] as number, layer.starts[mark + 1] as number];
      const room =
        layer.kind === 'dots'
          ? (layer.radii[mark] as number)
          : layer.kind === 'lines'
            ? (layer.widths[mark] as number) / 2
            : 0;
      for (let p = from; p < to; p++) {
        if (!inside(layer.points[p * 2] as number, layer.points[p * 2 + 1] as number, room)) {
          found.add(`a mark leaves the ${layer.kind}`);
        }
      }
    }
  }
  return [...found];
}

/** Two drawings are the same when all their numbers are. */
const same = (a: readonly Layer[], b: readonly Layer[]): boolean => {
  const equal = (x: ArrayLike<number>, y: ArrayLike<number>) => {
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  };
  return (
    a.length === b.length &&
    a.every((one, i) => {
      const other = b[i] as Layer;
      if (one.kind !== other.kind || one.ink !== other.ink || one.alpha !== other.alpha) {
        return false;
      }
      if (!equal(one.points, other.points) || !equal(one.times, other.times)) return false;
      if (one.kind === 'lines' && other.kind === 'lines') return equal(one.widths, other.widths);
      if (one.kind === 'dots' && other.kind === 'dots') return equal(one.radii, other.radii);
      return true;
    })
  );
};

it('has all families of group A', () => {
  expect(FAMILIES.map(({ id }) => id).sort()).toEqual([...IDS].sort());
});

it('fills a sheet with two seconds, with very soft notes and with one voice', () => {
  for (const id of ['blip', 'faint', 'voice'] as const) {
    const map = extract(renderStudy(id), DEMO_RATE);
    for (const family of FAMILIES) {
      for (const form of family.forms) {
        for (const [shape, box] of Object.entries(BOXES)) {
          const layers = generate(map, request(family.id, form, { box }));
          const at = `${form.id} ${id} ${shape}`;
          expect(faults(layers, box), at).toEqual([]);
          // From one side of the sheet to the other, nearly.
          const [x, y] = [0, 1].map((axis) => {
            let [low, high] = [Infinity, -Infinity];
            for (const { points } of layers) {
              for (let p = axis; p < points.length; p += 2) {
                low = Math.min(low, points[p] as number);
                high = Math.max(high, points[p] as number);
              }
            }
            return (high - low) / (axis ? box.height : box.width);
          }) as [number, number];
          expect(Math.max(x, y), at).toBeGreaterThan(0.7);
        }
      }
    }
  }
});

for (const family of FAMILIES) {
  describe(`${family.id}`, () => {
    it('offers 5 to 9 parameters, at least two of them live, and names only its own', () => {
      expect(family.params.length).toBeGreaterThanOrEqual(5);
      expect(family.params.length).toBeLessThanOrEqual(9);
      for (const form of family.forms) {
        const own = family.params.filter(({ forms }) => forms?.includes(form.id) ?? true);
        expect(Object.keys(startOf(form).params).sort(), form.id).toEqual(
          own.map(({ id }) => id).sort(),
        );
        expect(
          own.some((spec) => isLive(spec, form.id)),
          form.id,
        ).toBe(true);
        for (const { id, min, max } of own) {
          const value = startOf(form).params[id] as number;
          expect(value >= min && value <= max, `${form.id} ${id}`).toBe(true);
        }
      }
    });

    for (const form of family.forms) {
      const own = family.params.filter(({ forms }) => forms?.includes(form.id) ?? true);

      it(`${form.id}: draws every sound in every frame and ink`, () => {
        for (const [name, map] of sounds) {
          for (const [shape, box] of Object.entries(BOXES)) {
            const layers = generate(map, request(family.id, form, { box }));
            expect(faults(layers, box), `${name} ${shape}`).toEqual([]);
            expect(pointCount(layers), `${name} ${shape}`).toBeLessThanOrEqual(60_000);
            if (map === silence) continue;
            expect(pointCount(layers), `${name} ${shape}`).toBeGreaterThan(60);
          }
          for (const by of MODES) {
            const inks: InkPlan = { by, steps: 12, ramp: true };
            const layers = generate(map, request(family.id, form, { inks }));
            expect(faults(layers, BOXES.tall as Box), `${name} ${by}`).toEqual([]);
            expect(layers.every(({ ink }) => ink >= 0 && ink < 12)).toBe(true);
          }
        }
      });

      it(`${form.id}: gives the same drawing twice, and another one for another sound`, () => {
        const [a, b, c] = ['ballast', 'ballast', 'glasswork'].map((id) =>
          generate(demoMap(id as 'ballast'), request(family.id, form)),
        ) as [Layer[], Layer[], Layer[]];
        expect(same(a, b)).toBe(true);
        expect(same(a, c)).toBe(false);
      });

      it(`${form.id}: draws two seconds, and a part with a single attack`, () => {
        const map = demoMap('ballast');
        const [first, second] = map.onsets.slice(20, 22) as [Onset, Onset];
        const ranges = [
          { from: 0.4, to: 0.4 + 2 / map.duration },
          { from: first.time - 1e-5, to: (first.time + second.time) / 2 },
        ];
        for (const [name, sound] of sounds) {
          for (const range of ranges) {
            const layers = generate(sound, request(family.id, form, { range }));
            expect(faults(layers, BOXES.tall as Box), `${name} ${range.from}`).toEqual([]);
          }
        }
        // One attack in an otherwise empty file.
        const lone: SoundMap = {
          ...silence,
          peak: 0.5,
          onsets: [{ time: 0.5, strength: 1, pitch: 0.4, pan: 0 }],
          rmsEnvelope: silence.rmsEnvelope.map((_, i) => (i === 1024 ? 0.3 : 0)),
        };
        expect(faults(generate(lone, request(family.id, form)), BOXES.tall as Box)).toEqual([]);
      });

      it(`${form.id}: holds at both ends of every parameter, and each one matters`, () => {
        const start = startOf(form).params;
        for (const spec of own) {
          for (const [shape, box] of Object.entries(BOXES)) {
            const ends = [spec.min, spec.max].map((value) =>
              generate(
                demoMap('glasswork'),
                request(family.id, form, { box, params: { ...start, [spec.id]: value } }),
              ),
            ) as [Layer[], Layer[]];
            for (const layers of ends) {
              const at = `${spec.id} ${shape}`;
              expect(faults(layers, box), at).toEqual([]);
              expect(pointCount(layers), at).toBeLessThanOrEqual(240_000);
            }
            // Half a turn left and half a turn right end in the same place.
            const still = generate(demoMap('glasswork'), request(family.id, form, { box }));
            expect(
              same(...ends) && same(still, ends[0]),
              `${spec.id} changes nothing in ${shape}`,
            ).toBe(false);
          }
          for (const id of ['tidewater', 'ballast'] as const) {
            for (const value of [spec.min, spec.max]) {
              const params = { ...start, [spec.id]: value };
              const layers = generate(demoMap(id), request(family.id, form, { params }));
              expect(faults(layers, BOXES.tall as Box), `${id} ${spec.id} ${value}`).toEqual([]);
            }
          }
        }
      }, 60_000);

      it(`${form.id}: every live parameter and mark target follows the sound`, () => {
        const map = demoMap('ballast');
        const plain = generate(map, request(family.id, form));
        const targets = [
          ...own.filter((spec) => isLive(spec, form.id)).map(({ id }) => id),
          ...(form.marks ?? []),
        ];
        for (const to of targets) {
          const steered = generate(
            map,
            request(family.id, form, { mappings: [newMapping('loudness', to)] }),
          );
          expect(same(plain, steered), to).toBe(false);
          const wrong = faults(steered, BOXES.tall as Box);
          // Moving finished marks may push them over the edge. Steering a parameter may not.
          expect(
            to.startsWith('mark.') ? wrong.filter((fault) => !fault.includes('leaves')) : wrong,
            to,
          ).toEqual([]);
        }
        // Weight only shows on lines and turning only on marks that are not round.
        const kinds = new Set(plain.map(({ kind }) => kind));
        if (form.marks?.includes('mark.weight')) expect(kinds.has('lines')).toBe(true);
        if (form.marks?.includes('mark.turn')) expect(kinds.has('shapes')).toBe(true);
      });

      it(`${form.id}: looks the same at the origin and elsewhere at another scale`, () => {
        const frames: { box: Box; unit: number }[] = [
          { box: { x: 100, y: 150, width: 2200, height: 2300 }, unit: 2.4 },
          { box: { x: 211.2, y: 96.7, width: 3100, height: 1240 }, unit: 2.4 },
          { box: { x: 144, y: 144, width: 2112, height: 2112 }, unit: 2.4 },
        ];
        for (const { box, unit } of frames) {
          for (const id of DEMO_IDS) {
            for (const by of MODES) {
              const scale = UNIT / unit;
              const inks = threeInks(by);
              const placed = generate(demoMap(id), request(family.id, form, { box, unit, inks }));
              const own = generate(
                demoMap(id),
                request(family.id, form, {
                  box: { x: 0, y: 0, width: box.width * scale, height: box.height * scale },
                  unit: UNIT,
                  inks,
                }),
              );
              const at = `${id} ${by} ${box.width}`;
              const shape = (layers: Layer[]) =>
                layers.map((l) => [l.kind, l.ink, l.times.length, l.points.length]);
              expect(shape(own), at).toEqual(shape(placed));
              let far = 0;
              let late = 0;
              let wide = 0;
              placed.forEach((layer, i) => {
                const other = own[i] as Layer;
                const sizes = (l: Layer) =>
                  l.kind === 'dots' ? l.radii : l.kind === 'lines' ? l.widths : [];
                layer.points.forEach((n, j) => {
                  const there = (other.points[j] as number) / scale + (j % 2 ? box.y : box.x);
                  far = Math.max(far, Math.abs(n - there));
                });
                layer.times.forEach((t, j) => {
                  late = Math.max(late, Math.abs(t - (other.times[j] as number)));
                });
                Array.from(sizes(layer)).forEach((n, j) => {
                  wide = Math.max(wide, Math.abs(n - (sizes(other)[j] as number) / scale));
                });
              });
              expect(far, `${at} points`).toBeLessThan(0.01);
              expect(late, `${at} times`).toBeLessThan(1e-5);
              expect(wide, `${at} sizes`).toBeLessThan(0.002);
            }
          }
        }
      }, 60_000);
    }
  });
}
