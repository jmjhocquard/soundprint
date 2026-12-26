import { describe, expect, it } from 'vitest';
import { ALL_FAMILIES, type FamilyId } from '../src/art/families.ts';
import { generate } from '../src/art/generate.ts';
import { newMapping } from '../src/art/mapping.ts';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject } from '../src/doc/types.ts';
import { setFamily, setForm } from '../src/editor/artwork.ts';
import { middleOf, newArt } from '../src/editor/make.ts';
import * as steer from '../src/editor/mappings.ts';
import { insert } from '../src/editor/tree.ts';
import { openingDoc } from '../src/studio/start.ts';
import { demoMap } from './support/sounds.ts';

const FORMS = ALL_FAMILIES.flatMap(({ id, forms }) =>
  forms.map((form) => [id as FamilyId, form.id] as const),
);
const doc = openingDoc();
const art = (family: FamilyId, form: string): ArtObject =>
  newArt(doc, family, form, middleOf(doc, 0.8));
const targetOf = ({ family, form }: ArtObject, id: string) =>
  steer.targetsOf(family, form).find((target) => target.id === id) as steer.Target;
const marks = ({ family, form, params, reading, seed, mappings }: ArtObject) => {
  const layers = generate(demoMap('ballast'), {
    ...{ family, form, params, reading, seed, mappings, unit: 1 },
    ...{ inks: { by: 'one', steps: 1, ramp: false }, range: { from: 0, to: 1 } },
    box: { x: 0, y: 0, width: 400, height: 500 },
  });
  const count = layers.reduce((sum, { times }) => sum + times.length, 0);
  const text = JSON.stringify(layers, (_, part) =>
    ArrayBuffer.isView(part) ? Object.values(part) : part,
  );
  return { count, text };
};

describe('what the sound can steer', () => {
  it.each(FORMS)('changes %s/%s at once, and leaves a drawing', (family, form) => {
    const plain = art(family, form);
    const before = marks(plain);
    const targets = steer.targetsOf(family, form);
    expect(new Set(targets.map(({ name }) => name)).size).toBe(targets.length);
    for (const { id, name } of targets) {
      const steered = steer.addMapping(plain, id);
      const after = marks(steered);
      expect(after.text, name).not.toBe(before.text);
      expect(after.count, name).toBeGreaterThan(before.count * 0.1);
      const [only] = steer.mappingsOf(steered) as [ReturnType<typeof steer.mappingsOf>[number]];
      for (const share of only.mapping.output) {
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(1);
      }
    }
  });

  it('starts around the present setting', () => {
    const object = art('strata', 'moments');
    const target = targetOf(object, 'relief');
    const at = (relief: number) =>
      steer.startMapping({ ...object, params: { ...object.params, relief } }, target).output;
    expect(at(50)).toEqual([0.25, 0.75]);
    expect(at(0)).toEqual([0, 0.5]);
    expect(at(100)).toEqual([0.5, 1]);
  });
});

describe('a mapping of an artwork', () => {
  const start = steer.addMapping(art('strata', 'moments'), 'mark.weight');

  it('is there once, however often it is asked for', () => {
    expect(steer.addMapping(start, 'mark.weight')).toBe(start);
    expect(steer.addMapping(start, 'rows')).toBe(start);
    expect(steer.addMapping(start, 'mark.turn')).toBe(start);
    expect(steer.mappingsOf(start).map(({ target }) => target.id)).toEqual(['mark.weight']);
  });

  it('is set, turned off and dropped without touching the others', () => {
    const two = steer.addMapping(start, 'relief');
    const set = steer.setMapping(two, 'relief', { from: 'high', curve: 0.5 });
    expect(steer.mappingTo(set, 'relief')).toMatchObject({ from: 'high', curve: 0.5 });
    expect(set.mappings[0]).toBe(two.mappings[0]);
    const off = steer.setMapping(set, 'relief', { off: true });
    expect(marks(off).text).toBe(marks(start).text);
    expect(steer.setMapping(off, 'relief', { off: undefined }).mappings).toEqual(set.mappings);
    const joined = steer.setMapping(off, 'relief', { with: { from: 'low', how: 'add' } });
    expect(steer.restartMapping(joined, 'relief').mappings).toEqual(two.mappings);
    expect(steer.dropMapping(off, 'relief').mappings).toEqual(start.mappings);
    expect(steer.dropMapping(start, 'relief')).toBe(start);
    expect(steer.setMapping(start, 'relief', { curve: 1 })).toBe(start);
  });

  it('is the one that is drawn when a file has it twice, and one after an edit', () => {
    const twice: ArtObject = {
      ...start,
      mappings: [
        newMapping('high', 'relief'),
        { ...newMapping('low', 'relief'), curve: 1 },
        { ...newMapping('width', 'relief'), off: true },
      ],
    };
    expect(steer.mappingTo(twice, 'relief')?.from).toBe('low');
    expect(steer.mappingsOf(twice)).toHaveLength(1);
    const { mappings } = steer.setMapping(twice, 'relief', { smooth: 0.3 });
    expect(mappings).toHaveLength(1);
    expect(marks({ ...twice, mappings: [twice.mappings[1] as never] }).text).toBe(
      marks(twice).text,
    );
  });

  it('waits while another form has no use for it, and goes with the settings of a family', () => {
    const steered = steer.addMapping(steer.addMapping(start, 'relief'), 'mark.across');
    const other = setForm(steered, 'cutouts');
    expect(steer.mappingsOf(other).map(({ target }) => target.id)).toEqual(['relief']);
    expect(steer.mappingsOf(setForm(other, 'moments'))).toHaveLength(3);
    const family = setFamily(steered, 'raster');
    expect(family.mappings.map(({ to }) => to)).toEqual(['mark.weight', 'mark.across']);
  });

  it('comes back from a file as it was', () => {
    const steered = steer.setMapping(start, 'mark.weight', {
      ...{ with: { from: 'attacks', how: 'most' }, input: [0.2, 0.8], steps: 4, threshold: 0.1 },
    });
    const read = readDoc(JSON.parse(JSON.stringify(insert(doc, [steered]))));
    expect(read.ok && read.notes).toEqual([]);
    const back = read.ok ? read.doc.objects.find(({ id }) => id === steered.id) : null;
    expect((back as ArtObject).mappings).toEqual(steered.mappings);
  });
});

describe('the sentence about a mapping', () => {
  const object = art('strata', 'moments');
  const target = targetOf(object, 'mark.weight');
  const base = steer.startMapping(object, target);

  it.each([
    [{}, 'goes from 0.4× to 2× as loudness rises.'],
    [{ invert: true }, 'goes from 2× to 0.4× as loudness rises.'],
    [{ input: [0.25, 1] as const }, 'goes from 0.4× to 2× as loudness rises from 25% to 100%.'],
    [{ input: [0.5, 0.5] as const }, 'is 0.4×, and 2× once loudness reaches 50%.'],
    [{ output: [0.5, 0.5] as const }, 'stays at 1.5×.'],
    [
      { with: { from: 'high', how: 'minus' } as const },
      'goes from 0.4× to 2× as loudness without highs rises.',
    ],
  ])('says %j', (part, says) => {
    expect(steer.sayMapping(target, { ...base, ...part })).toBe(`Weight of marks ${says}`);
  });
});
