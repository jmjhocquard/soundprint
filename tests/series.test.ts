import { beforeAll, describe, expect, it } from 'vitest';
import { ALL_FAMILIES, type FamilyId } from '../src/art/families.ts';
import { reactsTo } from '../src/art/reacts.ts';
import { DEMOS } from '../src/audio/demos.ts';
import { soundsOf } from '../src/desk/files.ts';
import { openingDoc } from '../src/desk/start.ts';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject, Doc, DocObject, SeriesSheet, TextObject, Vary } from '../src/doc/types.ts';
import { VARIES } from '../src/doc/types.ts';
import { setFamily } from '../src/editor/artwork.ts';
import { newText } from '../src/editor/make.ts';
import { presetFrom } from '../src/editor/ownPresets.ts';
import {
  addSounds,
  addVersion,
  MOST_SHEETS,
  moveSheet,
  removeSheet,
  setHeld,
  setSheetDetail,
  setVary,
  sheetOf,
  sheetsOf,
  turnSheet,
} from '../src/editor/series.ts';
import { insert, rebuild, update, walk } from '../src/editor/tree.ts';
import { evaluate } from '../src/scene/evaluate.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});
const see = (doc: Doc) => evaluate(doc, { faces, sound: () => demoMap('ballast'), art: () => [] });
const all = (doc: Doc): DocObject[] => [...walk(doc.objects)].map(({ object }) => object);
const artOf = (doc: Doc) => all(doc).find((object) => object.kind === 'art') as ArtObject;
const titleOf = (doc: Doc) => all(doc).find(({ role }) => role === 'title') as TextObject;
const printed = (doc: Doc, role: string): string => {
  const id = all(doc).find((object) => object.role === role)?.id ?? '';
  return (
    see(doc)
      .blocks.get(id)
      ?.lines.map(({ text }) => text.trim())
      .join(' ') ?? ''
  );
};
const keysOf = (doc: Doc) => [...see(doc).art.values()].map(({ key }) => key);
const nth = (doc: Doc, i: number) => sheetsOf(doc)[i] as SeriesSheet;
const sheet = (doc: Doc, i: number) => sheetOf(doc, nth(doc, i));

const files = [
  { id: 'f-1', name: '01_Élégie.wav' },
  { id: 'f-2', name: 'Second  track.mp3' },
];
const varying = (doc: Doc, ...what: Vary[]) =>
  what.reduce((now, id) => setVary(now, id, true), doc);
const album = (...what: Vary[]) => varying(addSounds(openingDoc(), files), ...what);

describe('a series in a document', () => {
  it('starts from the open sheet and reads back equal, without notes', () => {
    const doc = setSheetDetail(album('palette', 'seed'), 's2', 'note', 'For B.');
    expect(sheetsOf(doc).map(({ sound, turn }) => [sound.id, turn])).toEqual([
      [openingDoc().sound?.id, 0],
      ['f-1', 1],
      ['f-2', 2],
    ]);
    expect(readDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ ok: true, doc, notes: [] });
  });

  it('is read with care', () => {
    const good = nth(album(), 1);
    const raw = {
      ...album(),
      series: {
        vary: ['seed', 'nonsense', 'palette'],
        sheets: [
          good,
          good,
          null,
          { ...good, id: 's9', sound: null },
          { ...good, id: 's5', turn: -3 },
        ],
      },
    };
    const read = readDoc(JSON.parse(JSON.stringify(raw)));
    if (!read.ok) throw new Error(read.reason);
    expect(read.doc.series).toEqual({
      vary: ['palette', 'seed'],
      sheets: [good, { ...good, id: 's5', turn: 0 }],
    });
    expect(read.notes.length).toBeGreaterThanOrEqual(4);
    const empty = readDoc({ ...openingDoc(), series: { vary: [], sheets: [] } });
    expect(empty.ok && 'series' in empty.doc).toBe(false);
  });

  it('names its sounds, and is no part of a preset or of a single sheet', () => {
    const doc = album();
    expect(soundsOf(doc)).toEqual(['f-1', 'f-2']);
    expect('series' in presetFrom(doc, 'Mine')).toBe(false);
    expect('series' in sheet(doc, 1)).toBe(false);
    expect(soundsOf(sheet(doc, 1))).toEqual(['f-1']);
    expect(
      readDoc(JSON.parse(JSON.stringify(sheet(varying(doc, ...VARIES.map(({ id }) => id)), 2)))),
    ).toMatchObject({ ok: true, notes: [] });
  });

  it('holds only so many sheets', () => {
    const many = Array.from({ length: MOST_SHEETS + 20 }, (_, i) => ({
      id: `x${i}`,
      name: `${i}.wav`,
    }));
    const doc = addSounds(openingDoc(), many);
    expect(sheetsOf(doc)).toHaveLength(MOST_SHEETS);
    expect(new Set(sheetsOf(doc).map(({ id }) => id)).size).toBe(MOST_SHEETS);
    expect(addVersion(doc, 's1')).toBe(doc);
  });
});

describe('the words of a sheet', () => {
  // The opening layout sets its title in capitals.
  it('prints the name of the file, or the title a person gave it', () => {
    const doc = album();
    expect(printed(sheet(doc, 0), 'title')).toBe('BALLAST');
    expect(printed(sheet(doc, 1), 'title')).toBe('01 ÉLÉGIE');
    expect(printed(sheet(doc, 2), 'title')).toBe('SECOND TRACK');
    const named = setSheetDetail(doc, 's2', 'title', 'Élégie');
    expect(printed(sheet(named, 1), 'title')).toBe('ÉLÉGIE');
    expect(sheet(named, 1).name).toBe('Élégie');
    expect(setSheetDetail(named, 's2', 'title', ' ').series).toEqual(doc.series);
  });

  it('titles every track, also when a person has written the title of the first', () => {
    const doc = album();
    const own = { ...doc, details: { ...doc.details, title: 'My title', artist: 'Ensemble' } };
    expect([0, 1, 2].map((i) => printed(sheet(own, i), 'title'))).toEqual([
      'MY TITLE',
      '01 ÉLÉGIE',
      'SECOND TRACK',
    ]);
    expect([0, 1, 2].map((i) => printed(sheet(own, i), 'artist'))).toEqual([
      'Ensemble',
      'Ensemble',
      'Ensemble',
    ]);
  });

  it('never credits the artist of a demo with the track of somebody else', () => {
    const doc = album();
    expect(sheet(doc, 0).details.artist).toBe('Soundprint demo');
    expect(sheet(doc, 1).details.artist ?? '').toBe('');
    const other = DEMOS.find(({ id }) => id !== doc.sound?.id) as (typeof DEMOS)[number];
    const demos = addSounds(openingDoc(), [{ id: other.id, name: other.title }]);
    expect(sheet(demos, 1).details).toMatchObject({
      title: other.title,
      artist: 'Soundprint demo',
    });
  });
});

describe('what a sheet shares with the others', () => {
  it('is everything, until something may vary', () => {
    const doc = album();
    const { objects, palette, layout, page } = doc;
    for (const i of [0, 1, 2])
      expect(sheet(doc, i)).toMatchObject({ objects, palette, layout, page });
  });

  it('changes only what may vary', () => {
    const look = (doc: Doc) => {
      const { family, form, params, seed } = artOf(doc);
      return {
        palette: doc.palette.id,
        layout: doc.layout?.id,
        type: titleOf(doc).style.font,
        family,
        form,
        params,
        seed,
      };
    };
    for (const { id } of VARIES) {
      const doc = album(id);
      const [first, second] = [look(sheet(doc, 0)), look(sheet(doc, 1))];
      expect(first).toEqual(look(doc));
      expect(second[id], id).not.toEqual(first[id]);
      // Another family or form brings settings of its own.
      const along = id === 'family' ? ['form', 'params'] : id === 'form' ? ['params'] : [];
      for (const key of Object.keys(first) as (keyof typeof first)[]) {
        if (key !== id && !along.includes(key))
          expect(second[key], `${id}: ${key}`).toEqual(first[key]);
      }
    }
  });

  it('leaves held settings and locked objects alone', () => {
    const params = Object.keys(artOf(openingDoc()).params);
    const held = setHeld(album('params'), params[0] as string, true);
    for (let i = 0, doc = held; i < 6; i++, doc = addVersion(doc, 's2')) {
      const last = sheetsOf(doc).reduce((a, b) => (a.turn > b.turn ? a : b));
      const now = artOf(sheetOf(doc, last)).params;
      expect(now[params[0] as string]).toBe(artOf(held).params[params[0] as string]);
      expect(now).not.toEqual(artOf(held).params);
    }
    expect(setHeld(held, params[0] as string, false).objects).toEqual(album('params').objects);
    const free = album('family', 'type', 'params', 'seed');
    const locked = rebuild(free, (object) => ({ ...object, locked: true }));
    expect(sheet(locked, 1).objects).toEqual(locked.objects);
  });

  it('works without a title, a layout or a palette of the library', () => {
    const doc = album('type', 'layout', 'palette');
    const bare: Doc = {
      ...doc,
      layout: null,
      objects: [],
      palette: { ...doc.palette, id: 'custom' },
    };
    expect(sheet(bare, 1).objects).toEqual([]);
    expect(sheet(bare, 1).palette.id).not.toBe('custom');
    const words = insert(bare, [newText(bare, 20, 20, { text: 'Hello' })]);
    const [before, after] = [all(words)[0] as TextObject, all(sheet(words, 1))[0] as TextObject];
    expect(after.style.font).not.toBe(before.style.font);
  });
});

describe('versions and order', () => {
  it('draws two versions differently, with every form there is', () => {
    let seeded = 0;
    for (const { id, forms } of ALL_FAMILIES) {
      for (const form of forms) {
        const start = openingDoc();
        const art = artOf(start);
        const doc = varying(
          addVersion(
            update(start, [art.id], () => setFamily(art, id as FamilyId, form.id)),
            's1',
          ),
          'params',
          'seed',
        );
        if (reactsTo(id as FamilyId, form.id).seed) seeded++;
        const [one, two] = [artOf(sheet(doc, 0)), artOf(sheet(doc, 1))];
        expect(two.params, `${id}/${form.id}`).not.toEqual(one.params);
        expect(keysOf(sheet(doc, 0))).not.toEqual(keysOf(sheet(doc, 1)));
      }
    }
    expect(seeded).toBeGreaterThan(5);
  });

  it('changes no sheet when they are put in another order or one goes', () => {
    const doc = addVersion(album(...VARIES.map(({ id }) => id)), 's2');
    const before = new Map(sheetsOf(doc).map((one) => [one.id, sheetOf(doc, one)]));
    const moved = moveSheet(removeSheet(moveSheet(doc, 's3', -2), 's1'), 's2', 5);
    expect(sheetsOf(moved).map(({ id }) => id)).toEqual(['s3', 's4', 's2']);
    for (const one of sheetsOf(moved)) expect(sheetOf(moved, one)).toEqual(before.get(one.id));
  });

  it('puts a version beside its track and gives turns only once', () => {
    const doc = turnSheet(addVersion(album(), 's2'), 's1');
    expect(sheetsOf(doc).map(({ id, turn }) => [id, turn])).toEqual([
      ['s1', 4],
      ['s2', 1],
      ['s4', 3],
      ['s3', 2],
    ]);
  });

  it('is no series any more without a sheet', () => {
    const doc = ['s1', 's2', 's3'].reduce(removeSheet, album());
    expect(doc).toEqual(openingDoc());
    expect(moveSheet(openingDoc(), 's1', 1)).toEqual(openingDoc());
  });
});
