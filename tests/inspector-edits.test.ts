import { beforeAll, describe, expect, it } from 'vitest';
import { ALL_FAMILIES, type FamilyId, familyOf } from '../src/art/families.ts';
import { generate } from '../src/art/generate.ts';
import { newMapping } from '../src/art/mapping.ts';
import { fromClassic } from '../src/doc/classic.ts';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject, Doc, Leaf, Paint } from '../src/doc/types.ts';
import { adjust } from '../src/editor/adjust.ts';
import * as art from '../src/editor/artwork.ts';
import { middleOf, newArt, startOf } from '../src/editor/make.ts';
import * as paints from '../src/editor/paint.ts';
import { find } from '../src/editor/tree.ts';
import { type Evaluated, evaluate } from '../src/scene/evaluate.ts';
import { PRESETS } from '../src/sheet/presets.ts';
import { openingSettings } from '../src/studio/settings.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { DEMO_IDS, demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});
const see = (doc: Doc): Evaluated =>
  evaluate(doc, { faces, sound: () => demoMap('ballast'), art: () => [] });
const sheet = (): Doc =>
  fromClassic(
    openingSettings({ title: 'Ballast', artist: 'Someone', note: 'Side A' }, PRESETS[1]?.id ?? ''),
    { id: 'ballast', name: 'ballast.wav' },
  );
/** What comes back when a document is saved and opened. */
const reopened = (doc: Doc) => readDoc(JSON.parse(JSON.stringify(doc)));
const expectKept = (doc: Doc) => expect(reopened(doc)).toEqual({ ok: true, doc, notes: [] });

const FORMS = ALL_FAMILIES.flatMap(({ id, forms }) =>
  forms.map((form) => [id as FamilyId, form.id] as const),
);
const drawing = (object: ArtObject, demo: (typeof DEMO_IDS)[number]) =>
  generate(demoMap(demo), {
    ...{ family: object.family, form: object.form, params: object.params },
    ...{ reading: object.reading, seed: object.seed, mappings: object.mappings },
    ...{ inks: { by: object.by, steps: 3, ramp: false }, unit: 1 },
    ...{ range: { from: 0, to: 1 }, box: { x: 0, y: 0, width: 600, height: 750 } },
  });

describe('an artwork', () => {
  const doc = sheet();
  const base = newArt(doc, 'strata', 'moments', middleOf(doc, 0.6));
  const held: ArtObject = {
    ...base,
    held: ['rows', 'weight'],
    mappings: [newMapping('loudness', 'relief'), newMapping('low', 'mark.weight')],
  };

  it.each(FORMS)('draws something after a change to %s/%s, and is kept', (family, form) => {
    const changed = art.setFamily(held, family, form);
    expect([changed.family, changed.form]).toEqual([family, form]);
    const specs = art.paramsOf(family, form);
    for (const { id, min, max } of specs) {
      expect(changed.params[id], id).toBeGreaterThanOrEqual(min);
      expect(changed.params[id], id).toBeLessThanOrEqual(max);
    }
    expect(DEMO_IDS.some((demo) => drawing(changed, demo).length > 0)).toBe(true);
    expectKept({ ...doc, objects: [...doc.objects, changed] });
  });

  it('keeps what a person set when only the form changes, and moves the rest', () => {
    const [one, two] = familyOf('wave').forms.map(({ id }) => id) as [string, string];
    const wave = art.setFamily(base, 'wave', one);
    const set = art.setReading(art.setParam(wave, 'reach', 0.77), { floor: 0.33 });
    const other = art.setForm(set, two);
    expect(other.params.reach).toBe(0.77);
    expect(other.reading.floor).toBe(0.33);
    expect(other.reading.contrast).toBe(startOf('wave', two).reading.contrast);
    const { reach: _, ...rest } = other.params;
    const { reach: __, ...start } = startOf('wave', two).params;
    expect(rest).toEqual(start);
    expect(art.setForm(other, one)).toEqual(set);
    expect(art.resetForm(set).params).toEqual(wave.params);
  });

  it('keeps the mappings and locks that still mean something in another family', () => {
    const changed = art.setFamily(held, 'wave');
    expect(changed.mappings.map(({ to }) => to)).toEqual(['mark.weight']);
    expect(art.setFamily(held, 'optic').held).toEqual(['weight']);
    expect(art.setFamily({ ...held, held: ['relief'] }, 'wave')).not.toHaveProperty('held');
  });

  it('leaves an artwork alone when nothing changes', () => {
    expect(art.setFamily(held, 'strata')).toBe(held);
    expect(art.setForm(held, 'moments')).toBe(held);
    expect(art.setForm(held, 'nonsense')).toBe(held);
  });

  it('stays in the layout whatever is drawn in it', () => {
    const shown = see(doc);
    const [id] = [...shown.objects].find(([, leaf]) => leaf.kind === 'art') as [string, Leaf];
    const next = adjust(doc, shown, [id], (leaf) => art.setFamily(leaf as ArtObject, 'liquid'));
    expect(find(next, id)).toMatchObject({ auto: true, family: 'liquid' });
    expect(see(next).objects.get(id)?.place).toEqual(shown.objects.get(id)?.place);
    expectKept(next);
  });

  it('never repeats a version soon', () => {
    const seeds = new Set<number>([0]);
    for (let seed = 0, i = 0; i < 500; i++) {
      seed = art.nextSeed(seed);
      expect(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff).toBe(true);
      seeds.add(seed);
    }
    expect(seeds.size).toBe(501);
  });
});

describe('the colours of an artwork', () => {
  const { palette } = sheet();
  const withColours = (colours: ArtObject['colours']): Doc => {
    const doc = sheet();
    const object = newArt(doc, 'wave', 'column', middleOf(doc, 0.5));
    return { ...doc, objects: [...doc.objects, { ...object, colours }] };
  };

  it('go from inks to a gradient and back', () => {
    const inks = { kind: 'inks', colours: ['ink1', 'ink2', 'ink3'] } as const;
    const ramp = art.setColourKind(inks, 'ramp', palette);
    expect(ramp).toMatchObject({ kind: 'ramp', steps: 8 });
    expectKept(withColours(ramp));
    const back = art.setColourKind(ramp, 'inks', palette);
    expect(back.kind === 'inks' && [...back.colours].sort()).toEqual(['ink1', 'ink2', 'ink3']);
    expect(art.setColourKind(ramp, 'ramp', palette)).toBe(ramp);
  });

  it('always have two ends in a gradient, even with one ink', () => {
    const one = { ...palette, inks: ['#101010'] };
    const ramp = art.setColourKind({ kind: 'inks', colours: ['ink1'] }, 'ramp', one);
    expect(ramp.kind === 'ramp' && ramp.stops.map(({ at }) => at)).toEqual([0, 1]);
  });

  it('can be added up to the limit and taken away down to one', () => {
    let colours: ArtObject['colours'] = { kind: 'inks', colours: ['ink1'] };
    for (let i = 0; i < 40; i++) colours = art.addColour(colours, palette);
    expect(colours.kind === 'inks' && colours.colours.length).toBe(art.MOST_COLOURS);
    expectKept(withColours(colours));
    for (let i = 0; i < 40; i++) colours = art.dropColour(colours, 0);
    expect(colours.kind === 'inks' && colours.colours.length).toBe(1);
  });
});

describe('a paint', () => {
  const { palette } = sheet();
  const filled = (fill: Paint): Doc => {
    const doc = sheet();
    return adjust(doc, see(doc), ['title'], (leaf) => ({ ...leaf, fill }) as Leaf);
  };

  it('keeps its colour as it turns from one kind into another', () => {
    const linear = paints.toKind('#aa3311', 'linear', palette);
    expect(paints.kindOf(linear)).toBe('linear');
    expect(paints.kindOf(paints.toKind(linear, 'radial', palette))).toBe('radial');
    expect(paints.toKind(linear, 'solid', palette)).toBe('#aa3311');
    expect(paints.toKind('none', 'solid', palette)).toBe('ink1');
    for (const paint of ['none', 'paper', '#12345678', linear] as Paint[]) {
      expectKept(filled(paint));
    }
  });

  it('writes an opacity only where there is one', () => {
    expect(paints.withAlpha('#ABCDEF', 1)).toBe('#abcdef');
    expect(paints.withAlpha('#abcdef', 0.5)).toBe('#abcdef80');
    expect(paints.withAlpha('#abcdef12', 0)).toBe('#abcdef00');
    expect(paints.describe('#abcdef80')).toBe('#ABCDEF, 50%');
    expect(paints.describe('ink1')).toBe('Main ink');
  });

  it('gets a new stop in the widest gap, in the colour that was there', () => {
    const stops = [
      { at: 0.2, colour: '#000000' },
      { at: 0, colour: '#ffffff' },
      { at: 1, colour: '#000000' },
    ];
    const { stops: next, index } = paints.addStop(stops, palette);
    expect(next.map(({ at }) => at)).toEqual([0, 0.2, 0.6, 1]);
    expect(next[index]).toEqual({ at: 0.6, colour: '#000000' });
    let many: readonly { at: number; colour: string }[] = stops;
    for (let i = 0; i < 30; i++) many = paints.addStop(many, palette).stops;
    expect(many).toHaveLength(paints.MOST_STOPS);
    expectKept(filled({ type: 'linear', angle: 0, stops: many }));
    for (let i = 0; i < 30; i++) many = paints.dropStop(many, 0);
    expect(many).toHaveLength(2);
  });

  it('is the same after two reversals', () => {
    const stops = [
      { at: 0, colour: 'paper' },
      { at: 0.3, colour: 'ink1' },
      { at: 1, colour: 'ink2' },
    ];
    expect(paints.reversed(stops).map(({ at }) => at)).toEqual([0, 0.7, 1]);
    expect(paints.reversed(paints.reversed(stops))).toEqual(stops);
  });
});
