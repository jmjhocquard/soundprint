import { beforeAll, describe, expect, it } from 'vitest';
import { ALL_FAMILIES, type FamilyId } from '../src/art/families.ts';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject, Doc, TextObject } from '../src/doc/types.ts';
import { paramsOf, setHold, vary } from '../src/editor/artwork.ts';
import { clearWords, faintWords } from '../src/editor/faint.ts';
import { KEEP_NOTHING, keeping } from '../src/editor/keeping.ts';
import { startOf } from '../src/editor/make.ts';
import { setInk } from '../src/editor/page.ts';
import { PRESETS } from '../src/editor/presets.ts';
import { rebuild, walk } from '../src/editor/tree.ts';
import { type Evaluated, evaluate } from '../src/scene/evaluate.ts';
import { openingDoc } from '../src/studio/start.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

const artIn = (doc: Doc) =>
  [...walk(doc.objects)].map(({ object }) => object).find((one) => one.kind === 'art') as ArtObject;
const textsIn = (doc: Doc) =>
  [...walk(doc.objects)].flatMap(({ object }) => (object.kind === 'text' ? [object] : []));

describe('varying the settings of an artwork', () => {
  const first = artIn(openingDoc());
  const forms = ALL_FAMILIES.flatMap(({ id, forms }) =>
    forms.map((form) => [id as FamilyId, form.id] as const),
  );

  it.each(forms)('moves %s/%s within its limits, the same way every time', (family, form) => {
    let art: ArtObject = { ...first, family, form, ...startOf(family, form), seed: 0 };
    for (let press = 0; press < 5; press++) {
      const next = vary(art);
      expect(vary(art)).toEqual(next);
      expect(next.params).not.toEqual(art.params);
      for (const { id, min, max } of paramsOf(family, form)) {
        expect(next.params[id], id).toBeGreaterThanOrEqual(min);
        expect(next.params[id], id).toBeLessThanOrEqual(max);
      }
      art = next;
    }
  });

  it('leaves alone what is held, and nothing is written down once nothing is', () => {
    const [one, two] = paramsOf(first.family, first.form).map(({ id }) => id) as [string, string];
    const held = setHold(setHold(first, one, true), two, true);
    let art = held;
    for (let press = 0; press < 8; press++) art = vary(art);
    expect(art.params[one]).toBe(first.params[one]);
    expect(art.params[two]).toBe(first.params[two]);
    expect(art.held).toEqual([one, two]);
    expect(setHold(setHold(held, one, false), two, false)).toEqual(first);
  });
});

describe('keeping what a person likes through a preset', () => {
  const mine: Doc = {
    ...rebuild(openingDoc(), (object) =>
      object.kind === 'text'
        ? {
            ...object,
            style: { ...object.style, font: object.role === 'title' ? 'gloock' : 'fragment-mono' },
          }
        : object,
    ),
    palette: { id: 'custom', paper: '#102030', inks: ['#f0e0d0', '#ff8800'] },
  };

  it('keeps the colours, the lettering, both or nothing, in every preset', () => {
    for (const { id, apply } of PRESETS) {
      const plain = apply(mine);
      expect(keeping(mine, plain, KEEP_NOTHING), id).toEqual(plain);
      const colours = keeping(mine, plain, { colours: true, type: false });
      expect(colours.palette, id).toEqual(mine.palette);
      expect(colours.objects, id).toEqual(plain.objects);
      const type = keeping(mine, plain, { colours: false, type: true });
      expect(type.palette, id).toEqual(plain.palette);
      for (const { role, style } of textsIn(type)) {
        if (role)
          expect(style.font, `${id} ${role}`).toBe(role === 'title' ? 'gloock' : 'fragment-mono');
      }
      // The sizes are the preset's own, and the result is a sheet that can be kept.
      expect(textsIn(type).map(({ style }) => style.size)).toEqual(
        textsIn(plain).map(({ style }) => style.size),
      );
      const both = keeping(mine, plain, { colours: true, type: true });
      expect(readDoc(JSON.parse(JSON.stringify(both)))).toEqual({ ok: true, doc: both, notes: [] });
    }
  });
});

describe('words that are hard to read', () => {
  let faces: Typefaces;
  beforeAll(async () => {
    faces = await classicTypefaces();
  });
  const see = (doc: Doc): Evaluated =>
    evaluate(doc, { faces, sound: () => demoMap('ballast'), art: () => [] });

  it('are found on plain paper, and can be read after one step', () => {
    const doc = openingDoc();
    expect(faintWords(doc, see(doc))).toEqual([]);
    const pale = setInk({ ...doc, palette: { ...doc.palette, paper: '#ffffff' } }, 0, '#f4f4e8');
    const found = faintWords(pale, see(pale));
    expect(found.length).toBeGreaterThan(0);
    const clear = clearWords(pale, see(pale));
    expect(faintWords(clear, see(clear))).toEqual([]);
    // Only the words change. The palette is the person's own.
    expect(clear.palette).toEqual(pale.palette);
    const changed = textsIn(clear).filter(
      (text, i) => text.fill !== (textsIn(pale)[i] as TextObject).fill,
    );
    expect(changed.map(({ id }) => id).sort()).toEqual([...found].sort());
  });

  it('are in none of the presets', () => {
    const found = PRESETS.flatMap(({ id, apply }) => {
      const doc = apply(openingDoc());
      return faintWords(doc, see(doc)).map((word) => `${id}: ${word}`);
    });
    expect(found).toEqual([]);
  });
});
