import { beforeAll, describe, expect, it } from 'vitest';
import { ALL_FAMILIES } from '../src/art/families.ts';
import { layoutOf } from '../src/doc/layouts.ts';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject, Doc } from '../src/doc/types.ts';
import { finishOf } from '../src/editor/finish.ts';
import { newShape } from '../src/editor/make.ts';
import * as pages from '../src/editor/page.ts';
import { PRESET_GROUPS, PRESETS } from '../src/editor/presets.ts';
import { insert } from '../src/editor/tree.ts';
import { CATALOGUE } from '../src/fonts/catalogue.ts';
import { COLLECTIONS, USES } from '../src/presets/library.ts';
import {
  COLOURS,
  factsOf,
  LETTERING,
  NO_PRESET_WISH,
  type PresetWish,
  presetsFor,
} from '../src/presets/shelf.ts';
import { evaluate, leavesOf } from '../src/scene/evaluate.ts';
import { openingDoc } from '../src/studio/start.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});
const see = (doc: Doc) => evaluate(doc, { faces, sound: () => demoMap('ballast'), art: () => [] });
const artOf = (doc: Doc) => doc.objects.find(({ role }) => role === 'art') as ArtObject;

describe('the presets', () => {
  it('are many, each with a name of its own and in one collection', () => {
    expect(PRESETS.length).toBeGreaterThanOrEqual(95);
    expect(new Set(PRESETS.map(({ id }) => id)).size).toBe(PRESETS.length);
    expect(new Set(PRESETS.map(({ name }) => name)).size).toBe(PRESETS.length);
    for (const { name, presets } of PRESET_GROUPS) {
      expect(presets.length, name).toBeGreaterThanOrEqual(4);
    }
  });

  it('differ in more than their colours', () => {
    const recipes = COLLECTIONS.flatMap((collection) => collection.recipes);
    const same = recipes.map(({ art, layout, font }) => `${art} ${layout} ${font}`);
    expect(new Set(same).size).toBe(recipes.length);
    // No drawing is used with one layout twice, and together they show every drawing.
    const pairs = recipes.map(({ art, layout }) => `${art} ${layout}`);
    expect(new Set(pairs).size).toBe(recipes.length);
    const all = ALL_FAMILIES.flatMap(({ id, forms }) => forms.map((form) => `${id}/${form.id}`));
    const used = new Set(PRESETS.map(({ art }) => art));
    expect(all.filter((art) => !used.has(art))).toEqual([]);
  });

  it('only name things that exist, with settings inside their limits', () => {
    for (const { recipes } of COLLECTIONS) {
      for (const recipe of recipes) {
        const { id, art, params = {}, layout, font, text, cut = {}, uses, italic } = recipe;
        const [family, form] = art.split('/');
        const spec = ALL_FAMILIES.find((one) => one.id === family);
        expect(
          spec?.forms.some((one) => one.id === form),
          id,
        ).toBe(true);
        for (const [name, value] of Object.entries(params)) {
          const param = spec?.params.find((one) => one.id === name);
          expect(param, `${id} ${name}`).toBeDefined();
          expect(param?.forms?.includes(form as string) ?? true, `${id} ${name}`).toBe(true);
          expect(value, `${id} ${name}`).toBeGreaterThanOrEqual(param?.min as number);
          expect(value, `${id} ${name}`).toBeLessThanOrEqual(param?.max as number);
        }
        expect(layoutOf(layout), id).toBeDefined();
        for (const name of [font, text]) {
          expect(
            CATALOGUE.some((one) => one.id === name),
            `${id} ${name}`,
          ).toBe(true);
        }
        const title = CATALOGUE.find((one) => one.id === font);
        if (italic)
          expect(
            title?.faces.some((face) => face.italic),
            id,
          ).toBe(true);
        for (const [tag, value] of Object.entries(cut)) {
          const axis = title?.axes.find((one) => one.tag === tag);
          const cuts = title?.faces.map(({ weight }) => weight);
          const fits = axis ? value >= axis.min && value <= axis.max : cuts?.includes(value);
          expect(fits, `${id} ${tag} ${value}`).toBe(true);
        }
        expect(
          uses.every((use) => USES.includes(use)),
          id,
        ).toBe(true);
      }
    }
  });

  it('give a sheet that can be saved and read again, with all of its words', () => {
    const start = openingDoc();
    for (const { id, apply } of PRESETS) {
      const doc = apply(start);
      const back = readDoc(JSON.parse(JSON.stringify(doc)));
      expect(back, id).toEqual({ ok: true, doc, notes: [] });
      expect(doc.details, id).toEqual(start.details);
      expect(doc.sound, id).toEqual(start.sound);
      expect(doc.page, id).toEqual(start.page);
      expect(
        leavesOf(doc.objects).every(({ role, auto }) => !role || auto),
        id,
      ).toBe(true);
    }
  });

  it('print what people read before what a meter shows', () => {
    const start = openingDoc();
    const recipes = COLLECTIONS.flatMap((collection) => collection.recipes);
    for (const { id, layout, figures } of recipes) {
      const doc = PRESETS.find((one) => one.id === id)?.apply(start) as Doc;
      const facts = doc.objects.filter(({ role }) => role === 'fact');
      const order = ['length', 'pulse', 'attacks', 'channels', 'peak', 'rms'];
      expect(
        facts.map((fact) => fact.id),
        id,
      ).toEqual(order);
      const many = figures ?? (layout === 'index' || layout === 'column' ? 6 : 3);
      expect(facts.filter(({ hidden }) => !hidden).length, id).toBe(many);
      expect(doc.layout?.artist, id).toBeGreaterThanOrEqual(1);
    }
    // Those of the first edition stay as they were.
    const first = PRESET_GROUPS.find(({ id }) => id === 'first')?.presets[0]?.apply(start) as Doc;
    expect(first.layout?.artist).toBeUndefined();
  });

  it('replace each other without a trace, and leave alone what a person added', () => {
    const start = openingDoc();
    const [first, second] = [PRESETS[0], PRESETS.find(({ id }) => id === 'basement')];
    const place = { x: 90, y: 90, width: 40, height: 40, turn: 0, flipX: false, flipY: false };
    const star = newShape(start, 'star', place);
    const own = insert(start, [star]);
    const once = first?.apply(own) as Doc;
    const twice = first?.apply(second?.apply(own) as Doc) as Doc;
    expect(twice).toEqual(once);
    expect(finishOf(second?.apply(own) as Doc)).toBe('copy');
    expect(leavesOf(once.objects).filter(({ id }) => id === star.id)).toEqual([star]);
  });

  it('take the shape of the sheet they are put on', () => {
    for (const wide of [false, true]) {
      let start = openingDoc();
      if (wide) start = pages.turnPage(start, see(start), 'reflow');
      for (const { id, apply, layout } of PRESETS) {
        const doc = apply(start);
        const { place } = see(doc).objects.get(artOf(doc).id) as ArtObject;
        const { width, height } = doc.page;
        expect(place.width, id).toBeLessThanOrEqual(width + 1e-6);
        expect(place.height, id).toBeLessThanOrEqual(height + 1e-6);
        if (layout === 'bare') expect([place.width, place.height]).toEqual([width, height]);
      }
    }
  });
});

describe('looking for a preset', () => {
  const ids = (wish: Partial<PresetWish>) =>
    presetsFor({ ...NO_PRESET_WISH, ...wish }).flatMap(({ presets }) =>
      presets.map(({ id }) => id),
    );

  it('shows all of them in their collections until something is asked for', () => {
    expect(presetsFor(NO_PRESET_WISH)).toEqual(PRESET_GROUPS);
    expect(ids({ collection: 'jazz' })).toEqual(
      PRESET_GROUPS.find(({ id }) => id === 'jazz')?.presets.map(({ id }) => id),
    );
  });

  it('finds words of every kind, whatever their case and accents', () => {
    expect(ids({ query: '  tonHÁLLE ' })).toEqual(['tonhalle']);
    expect(ids({ query: 'departure mono' })).toContain('phosphor-room');
    expect(ids({ query: 'japanese' })).toContain('seal');
    expect(ids({ query: 'gallery obi' })).toEqual([]);
    expect(presetsFor({ ...NO_PRESET_WISH, query: 'nothing at all' })).toEqual([]);
  });

  it('tells colours from what the sheet really gets', () => {
    expect(ids({ colour: 'one' })).toContain('basement');
    expect(ids({ colour: 'one' })).not.toContain('night-spectrum');
    expect(ids({ colour: 'ramp' })).toContain('night-spectrum');
    expect(ids({ colour: 'over' })).toContain('second-drum');
    expect(ids({ colour: 'dark' })).toContain('basement');
    expect(ids({ colour: 'tinted' })).toContain('white-cross');
    expect(ids({ colour: 'pale' })).toContain('tonhalle');
    // Every sheet has one kind of paper.
    const papers = (['pale', 'tinted', 'dark'] as const).flatMap((colour) => ids({ colour }));
    expect([...papers].sort()).toEqual(PRESETS.map(({ id }) => id).sort());
  });

  it('has something behind every filter, and combines them', () => {
    for (const lettering of LETTERING) expect(ids({ lettering }).length).toBeGreaterThan(0);
    for (const { id } of COLOURS) expect(ids({ colour: id }).length, id).toBeGreaterThan(3);
    for (const use of USES) expect(ids({ use }).length, use).toBeGreaterThan(3);
    for (const { id } of ALL_FAMILIES) expect(ids({ drawing: id }).length, id).toBeGreaterThan(0);
    const both = ids({ layouts: 'Quiet', use: 'Gallery print', colour: 'one' });
    expect(both.length).toBeGreaterThan(0);
    for (const id of both) {
      const facts = factsOf(PRESETS.find((one) => one.id === id) as (typeof PRESETS)[number]);
      expect(facts).toMatchObject({ layouts: 'Quiet' });
      expect(facts.colours).toContain('one');
    }
  });
});

describe('the fonts of the presets', () => {
  it('have the letters of Western Europe, but for one rare letter in two of them', () => {
    const letters = 'ÀÁÂÄÅÆÇÈÉÊËÌÍÎÏÑÒÓÔÖØÙÚÛÜàáâäåæçèéêëìíîïñòóôöøùúûüßŒœ0123456789&?!’';
    const lacking = PRESETS.flatMap(({ id, font }) => {
      const missing = CATALOGUE.find((one) => one.id === font)?.missingWestern ?? '';
      const lost = [...letters].filter((letter) => missing.includes(letter));
      return lost.length > 0 ? [`${id} ${font} ${lost.join('')}`] : [];
    });
    // These are taken from the stand-in.
    expect(lacking).toEqual(['shutter facade Øø', 'ice-core italiana œ']);
  });
});
