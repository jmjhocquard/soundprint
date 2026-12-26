import { describe, expect, it } from 'vitest';
import { ALL_FAMILIES, type FamilyId } from '../src/art/families.ts';
import { generate } from '../src/art/generate.ts';
import type { Layer } from '../src/art/geometry.ts';
import { threeInks } from '../src/art/inks.ts';
import { EASINGS, flashesIn, gainAt, MOTIONS, type Moment } from '../src/art/moment.ts';
import { Passage } from '../src/art/passage.ts';
import { extract } from '../src/audio/extract.ts';
import { fromClassic } from '../src/doc/classic.ts';
import { drawnAt, PLAIN_MOTION } from '../src/doc/motion.ts';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject, Doc, Motion } from '../src/doc/types.ts';
import { motionOf, setMotion, stillAt } from '../src/editor/motion.ts';
import { presetFrom } from '../src/editor/ownPresets.ts';
import { requestOf } from '../src/scene/evaluate.ts';
import { PRESETS } from '../src/v1/presets.ts';
import { openingSettings } from '../src/v1/settings.ts';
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
  it('comes softly, evenly or at once', () => {
    const at = (easing: Moment['easing']) => gainAt(moment(easing ? { easing } : {}), whole)(0.575);
    expect(at('even')).toBeCloseTo(0.25, 6);
    expect(at('soft')).toBeLessThan(0.2);
    expect(at('soft')).toBe(at(undefined));
    expect(at('quick')).toBeGreaterThan(0.5);
  });
  it('never flashes with the whole sheet more than three times a second', () => {
    // A strobe of noise, twelve times a second, is the worst that anyone could open.
    const strobe = Float32Array.from({ length: 44_100 * 6 }, (_, i) =>
      Math.floor(i / 1837.5) % 2 ? 0 : Math.sin(i * 0.9) * 0.8,
    );
    const maps = [map, demoMap('tidewater'), extract([strobe], 44_100)];
    for (const sound of maps) {
      const passage = new Passage(sound);
      const second = Math.round(1024 / passage.seconds);
      for (const { id } of EASINGS) {
        const levels = Array.from({ length: 1024 }, (_, i) =>
          gainAt(moment({ how: 'pulse', at: i / 1024, length: 0.01, easing: id }), passage)(0.5),
        );
        // Three flashes in one second are the limit of WCAG 2.3.1. One is a fall by a tenth and back.
        for (let from = 0; from + second <= levels.length; from++) {
          let [flashes, high, low] = [0, levels[from] as number, levels[from] as number];
          for (const level of levels.slice(from, from + second)) {
            if (low >= high - 0.1) {
              high = Math.max(high, level);
              low = level;
            } else if (level < low) low = level;
            else if (level > low + 0.1) [flashes, high, low] = [flashes + 1, level, level];
          }
          expect(flashes, `${id} from ${from}`).toBeLessThanOrEqual(3);
        }
        // Calm enough not to harm, and still a pulse.
        if (sound === map) expect(Math.max(...levels) - Math.min(...levels)).toBeGreaterThan(0.3);
      }
    }
  });
  it('stays as calm when a film shows the passage in less time', () => {
    for (const seconds of [4, 6, 10]) {
      const second = Math.ceil(1024 / seconds);
      const levels = (told: boolean) =>
        Float32Array.from({ length: 1024 }, (_, i) =>
          gainAt(
            moment({ how: 'pulse', at: i / 1024, length: 0.01, ...(told && { seconds }) }),
            whole,
          )(0.5),
        );
      // Without being told, it is evened out for the forty-six seconds of the sound.
      expect(flashesIn(levels(false), second)).toBeGreaterThan(3);
      expect(flashesIn(levels(true), second)).toBeLessThanOrEqual(3);
    }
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
    const plain = { how: 'build', length: 0.08, depth: 1, easing: 'soft', direction: 'forward' };
    expect(motionOf(doc)).toEqual({ ...plain, phase: 0, still: null });
    const other = { how: 'pass', length: 0.3, easing: 'quick', direction: 'both' } as const;
    for (const one of [setMotion(doc, { ...other, phase: 0.25 }), stillAt(doc, 0.4)]) {
      expect(readDoc(JSON.parse(JSON.stringify(one)))).toEqual({ ok: true, doc: one, notes: [] });
    }
    const odd = readDoc({ ...doc, motion: { how: 'fly', length: 9, depth: 'much', still: -1 } });
    expect(odd.ok && odd.doc.motion).toEqual({ ...plain, phase: 0, length: 1, still: 0 });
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
  it('can go back, there and back, and start anywhere', () => {
    const seen = (part: Partial<Motion>) => {
      const motion = { ...PLAIN_MOTION, ...part };
      return [0, 0.25, 0.5, 0.75, 1].map((at) => drawnAt(motion, at));
    };
    expect(seen({})).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(seen({ direction: 'back' })).toEqual([1, 0.75, 0.5, 0.25, 0]);
    expect(seen({ direction: 'both' })).toEqual([0, 0.5, 1, 0.5, 0]);
    expect(seen({ phase: 0.5 })).toEqual([0.5, 0.75, 1, 0.25, 0.5]);
    const back = setMotion(doc, { direction: 'back' });
    expect(requestOf(art as ArtObject, stillAt(back, 0.25)).moment?.at).toBe(0.75);
    expect(requestOf(art as ArtObject, stillAt(back, 0))).toEqual(requestOf(art as ArtObject, doc));
  });
  it('goes by the time of the sound where an artwork has a passage of its own', () => {
    const own = { ...(art as ArtObject), range: { from: 0.5, to: 1 } };
    expect(requestOf(own, stillAt(doc, 0.75)).moment?.at).toBeCloseTo(0.5, 9);
    expect(requestOf(own, stillAt(doc, 0.25)).moment?.at).toBe(0);
  });
  it('tells a pulse how long it lasts, and keeps that out of files', () => {
    const pulse = setMotion(doc, { how: 'pulse' });
    const seconds = (one: Doc, more: Partial<ArtObject> = {}) =>
      requestOf({ ...(art as ArtObject), ...more }, stillAt(one, 0.25, 6)).moment?.seconds;
    expect(seconds(pulse)).toBe(6);
    expect(seconds(setMotion(pulse, { direction: 'both' }))).toBe(3);
    expect(seconds(pulse, { range: { from: 0.5, to: 1 } })).toBe(3);
    // A moment that was kept, and everything that is not a pulse, is drawn as it always was.
    expect(requestOf(art as ArtObject, stillAt(pulse, 0.25)).moment).not.toHaveProperty('seconds');
    expect(requestOf(art as ArtObject, stillAt(doc, 0.25, 6)).moment).not.toHaveProperty('seconds');
    const read = readDoc(JSON.parse(JSON.stringify(stillAt(pulse, 0.25, 6))));
    expect(read.ok && read.doc.motion).toEqual(stillAt(pulse, 0.25).motion);
  });
  it('gives a preset neither its motion nor its moment', () => {
    expect(presetFrom(stillAt(doc, 0.4), 'Mine')).not.toHaveProperty('motion');
  });
});
