import { describe, expect, it } from 'vitest';
import { ALL_FAMILIES } from '../src/art/families.ts';
import { generate } from '../src/art/generate.ts';
import type { ArtObject, Doc } from '../src/doc/types.ts';
import { evaluate } from '../src/scene/evaluate.ts';
import { FORMS, formsFor, sampleOf } from '../src/studio/FormPicker.tsx';
import { openingDoc } from '../src/studio/start.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';

const doc = openingDoc();
const art = doc.objects.find((object): object is ArtObject => object.kind === 'art') as ArtObject;
// Nothing on a sample is text.
const faces = { cuts: () => [] } as unknown as Typefaces;
const look = (sample: Doc) =>
  evaluate(sample, { faces, sound: demoMap as never, art: () => undefined });

describe('the pictures to choose a drawing from', () => {
  it('are of every form there is, each once', () => {
    const count = ALL_FAMILIES.reduce((sum, { forms }) => sum + forms.length, 0);
    expect(new Set(FORMS.map(({ id }) => id)).size).toBe(count);
    expect(FORMS).toHaveLength(count);
  });

  it.each(FORMS.map((choice) => [choice.id, choice] as const))('show %s', (_, choice) => {
    const sample = sampleOf(doc, art, choice);
    const { missing, notices } = look(sample);
    expect(notices).toEqual([]);
    expect(missing).toHaveLength(1);
    const [{ sound, request } = {} as (typeof missing)[number]] = missing;
    expect(sound).toBe('ballast');
    expect(request).toMatchObject({ family: choice.family, form: choice.form });
    const layers = generate(demoMap('ballast'), request);
    expect(layers.reduce((sum, { times }) => sum + times.length, 0)).toBeGreaterThan(0);
  });

  it('keep the colours of the sheet, and leave the sheet alone', () => {
    const before = JSON.stringify(doc);
    const sample = sampleOf(doc, art, FORMS.at(-1) as (typeof FORMS)[number]);
    expect(sample.objects[0]).toMatchObject({ colours: art.colours, by: art.by });
    expect(sample.palette).toBe(doc.palette);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('are found by name and by what they show', () => {
    const ids = (query: string) => formsFor(query).map(({ id }) => id);
    expect(ids('')).toEqual(FORMS.map(({ id }) => id));
    expect(ids(' Strata MOMENTS ')).toEqual(['strata/moments']);
    expect(ids('rings').length).toBeGreaterThan(0);
    expect(ids('xyzzy')).toEqual([]);
  });

  it('put a family first that is called what was typed', () => {
    const [first, ...rest] = formsFor('wave');
    expect(first?.family).toBe('wave');
    expect(rest.some(({ family }) => family !== 'wave')).toBe(true);
    const families = formsFor('wave').map(({ family }) => family === 'wave');
    expect(families.lastIndexOf(true)).toBeLessThan(families.indexOf(false));
  });
});
