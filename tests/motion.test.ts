import { describe, expect, it } from 'vitest';
import { ALL_FAMILIES, type FamilyId } from '../src/art/families.ts';
import { generate } from '../src/art/generate.ts';
import type { Layer } from '../src/art/geometry.ts';
import { threeInks } from '../src/art/inks.ts';
import { gainAt, MOTIONS, type Moment } from '../src/art/moment.ts';
import { Passage } from '../src/art/passage.ts';
import { fromClassic } from '../src/doc/classic.ts';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject, Doc } from '../src/doc/types.ts';
import { motionOf, setMotion, stillAt } from '../src/editor/motion.ts';
import { presetFrom } from '../src/editor/ownPresets.ts';
import { requestOf } from '../src/scene/evaluate.ts';
import { PRESETS } from '../src/sheet/presets.ts';
import { openingSettings } from '../src/studio/settings.ts';
import { demoMap } from './support/sounds.ts';

const map = demoMap('ballast');
const whole = new Passage(map);
const moment = (part: Partial<Moment>): Moment => ({
  ...{ how: 'build', at: 0.5, length: 0.1, depth: 1 },
  ...part,
});

describe('how much is heard of each moment', () => {
  it('builds up, a little ahead of the sound, and ends whole', () => {
    const half = gainAt(moment({}), whole);
    expect([0, 0.3, 0.5].map(half)).toEqual([1, 1, 1]);
    expect(half(0.55)).toBeCloseTo(0.5, 5);
    for (const time of [0.6, 0.8, 1]) expect(half(time)).toBeCloseTo(0, 9);
    const end = gainAt(moment({ at: 1 }), whole);
    expect([0, 0.5, 1].map(end)).toEqual([1, 1, 1]);
  });
  it('passes by, and runs from the end into the start', () => {
    const now = gainAt(moment({ how: 'pass', length: 0.4 }), whole);
    expect(now(0.5)).toBe(1);
    // It comes within 0.08 and goes within 0.32.
    expect(now(0.6)).toBe(0);
    expect(now(0.4)).toBeGreaterThan(0.5);
    expect(now(0.1)).toBe(0);
    const start = gainAt(moment({ how: 'pass', length: 0.4, at: 0 }), whole);
    expect(start(0.95)).toBeGreaterThan(0.5);
    const end = gainAt(moment({ how: 'pass', length: 0.4, at: 1 }), whole);
    for (const time of [0, 0.2, 0.8, 0.97]) expect(end(time)).toBeCloseTo(start(time), 9);
  });
  it('pulses with the loudness, all of it at once', () => {
    const levels = [0.02, 0.3, 0.5, 0.7].map((at) => {
      const gain = gainAt(moment({ how: 'pulse', at }), whole);
      expect(gain(0.1)).toBe(gain(0.9));
      return gain(0.5);
    });
    expect(Math.max(...levels)).toBeGreaterThan(Math.min(...levels) + 0.1);
  });
  it('leaves as much as the depth says', () => {
    for (const { id } of MOTIONS) {
      const gain = gainAt(moment({ how: id, depth: 0.25 }), whole);
      for (const time of [0, 0.45, 0.62, 0.99]) expect(gain(time)).toBeGreaterThanOrEqual(0.75);
    }
  });
});

describe.each(ALL_FAMILIES.flatMap((family) => family.forms.map((form) => ({ family, form }))))(
  '$family.id/$form.id in motion',
  ({ family, form }) => {
    const params = Object.fromEntries(
      family.params.map(({ id, min, max }) => [id, form.start?.params[id] ?? (min + max) / 2]),
    );
    const draw = (now?: Moment) =>
      generate(map, {
        ...{
          family: family.id as FamilyId,
          form: form.id,
          params,
          inks: threeInks('pitch'),
          seed: 1,
        },
        reading: form.start?.reading ?? { floor: 0.1, contrast: 1 },
        ...{ range: { from: 0, to: 1 }, unit: 3, moment: now },
        box: { x: 0, y: 0, width: 1500, height: 2000 },
      });
    const still = draw();
    const sizeOf = (layers: readonly Layer[]) =>
      layers.reduce((sum, layer) => {
        if (layer.kind === 'dots') return layer.radii.reduce((a, r) => a + r * r, sum);
        for (let i = 0; i < layer.times.length; i++) {
          const [from, to] = [layer.starts[i] as number, layer.starts[i + 1] as number];
          let [area, length] = [0, 0];
          for (let p = from; p < to; p++) {
            const q = p + 1 < to ? p + 1 : from;
            const [ax, ay] = [layer.points[p * 2] as number, layer.points[p * 2 + 1] as number];
            const [bx, by] = [layer.points[q * 2] as number, layer.points[q * 2 + 1] as number];
            area += ax * by - bx * ay;
            if (q !== from) length += Math.hypot(bx - ax, by - ay);
          }
          sum += layer.kind === 'lines' ? length * (layer.widths[i] as number) : Math.abs(area) / 2;
        }
        return sum;
      }, 0);

    it('ends a build-up with the whole drawing, and is always the same', () => {
      expect(draw(moment({ at: 1 }))).toEqual(still);
      expect(draw(moment({ how: 'pass' }))).toEqual(draw(moment({ how: 'pass' })));
    });
    it('changes, and only within its frame', () => {
      const half = draw(moment({ at: 0.4 }));
      expect(half).not.toEqual(still);
      expect(draw(moment({ at: 0.4, how: 'pass' }))).not.toEqual(half);
      expect(draw(moment({ at: 0.03, how: 'pulse' }))).not.toEqual(still);
      for (const layer of half) {
        for (const value of layer.points) expect(Number.isFinite(value)).toBe(true);
      }
      // Drawings of levels can hold as much ink when they are flat. Marks cannot.
      if (form.moves !== 'levels') expect(sizeOf(half)).toBeLessThan(sizeOf(still) * 0.9);
    });
  },
);

describe('a document in motion', () => {
  const doc: Doc = fromClassic(
    openingSettings({ title: 'Ballast', artist: '', note: '' }, PRESETS[0]?.id ?? ''),
    { id: 'ballast', name: 'Ballast' },
  );
  const [art] = doc.objects.filter((object): object is ArtObject => object.kind === 'art');

  it('is read back as it was, and damaged settings become plain ones', () => {
    expect(motionOf(doc)).toEqual({ how: 'build', length: 0.08, depth: 1, still: null });
    for (const one of [setMotion(doc, { how: 'pass', length: 0.3 }), stillAt(doc, 0.4)]) {
      expect(readDoc(JSON.parse(JSON.stringify(one)))).toEqual({ ok: true, doc: one, notes: [] });
    }
    const odd = readDoc({ ...doc, motion: { how: 'fly', length: 9, depth: 'much', still: -1 } });
    expect(odd.ok && odd.doc.motion).toEqual({ how: 'build', length: 1, depth: 1, still: 0 });
    expect(odd.ok && odd.notes.length).toBeGreaterThan(0);
  });
  it('asks for the artwork of a moment only once one is kept', () => {
    const plain = requestOf(art as ArtObject, doc);
    expect(plain.moment).toBeUndefined();
    expect(requestOf(art as ArtObject, setMotion(doc, { how: 'pass' }))).toEqual(plain);
    expect(requestOf(art as ArtObject, stillAt(doc, 0.4)).moment?.at).toBe(0.4);
    // At its end a build-up is the drawing itself, and does not have to be drawn again.
    expect(requestOf(art as ArtObject, stillAt(doc, 1))).toEqual(plain);
  });
  it('goes by the time of the sound where an artwork has a passage of its own', () => {
    const own = { ...(art as ArtObject), range: { from: 0.5, to: 1 } };
    expect(requestOf(own, stillAt(doc, 0.75)).moment?.at).toBeCloseTo(0.5, 9);
    expect(requestOf(own, stillAt(doc, 0.25)).moment?.at).toBe(0);
  });
  it('gives a preset neither its motion nor its moment', () => {
    expect(presetFrom(stillAt(doc, 0.4), 'Mine')).not.toHaveProperty('motion');
  });
});
