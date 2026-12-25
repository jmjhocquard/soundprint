import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ALL_FAMILIES, type FamilyId } from '../src/art/families.ts';
import { reactsTo } from '../src/art/reacts.ts';
import { DEMOS } from '../src/audio/demos.ts';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject, Doc, DocObject, SeriesSheet, TextObject, Vary } from '../src/doc/types.ts';
import { VARIES } from '../src/doc/types.ts';
import { paramsOf, setFamily } from '../src/editor/artwork.ts';
import { newText } from '../src/editor/make.ts';
import { presetFrom } from '../src/editor/ownPresets.ts';
import {
  addSounds,
  addVersion,
  detailsShown,
  MOST_SHEETS,
  moveSheet,
  removeSheet,
  setHeld,
  setSheetDetail,
  setVary,
  sheetMaker,
  sheetOf,
  sheetsOf,
  turnSheet,
} from '../src/editor/series.ts';
import { wordsOf } from '../src/editor/sound.ts';
import { insert, rebuild, update, walk } from '../src/editor/tree.ts';
import { cellsFor, placed } from '../src/output/contact.ts';
import { boundsOf } from '../src/output/trace.ts';
import { evaluate } from '../src/scene/evaluate.ts';
import type { SceneNode } from '../src/scene/types.ts';
import { soundsOf } from '../src/studio/files.ts';
import type { Keeper } from '../src/studio/keeper.ts';
import { boardDoc, keepSheets } from '../src/studio/seriesFiles.ts';
import type { Session } from '../src/studio/session.ts';
import { openingDoc } from '../src/studio/start.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces, libraryTypefaces } from './support/typefaces.ts';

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
    expect(printed(sheet(doc, 1), 'title')).toBe('ÉLÉGIE');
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
      'ÉLÉGIE',
      'SECOND TRACK',
    ]);
    expect([0, 1, 2].map((i) => printed(sheet(own, i), 'artist'))).toEqual([
      'Ensemble',
      'Ensemble',
      'Ensemble',
    ]);
  });

  it('leaves the number of a track out of its title, and no other number', () => {
    const titleOf = (name: string) => wordsOf({ id: 'f', name }).title;
    for (const [name, title] of [
      ['01_Élégie.wav', 'Élégie'],
      ['02 - Second.mp3', 'Second'],
      ['1-03 Third.flac', 'Third'],
      ['7. Seventh.wav', 'Seventh'],
      ['12 \u2013 Twelfth.wav', 'Twelfth'],
      ['99 Luftballons.mp3', '99 Luftballons'],
      ['7 rings.mp3', '7 rings'],
      ['4′33″.wav', '4′33″'],
      ['01.wav', '01'],
      ['1-800-273.wav', '1-800-273'],
      ['2.5 Miles.wav', '2.5 Miles'],
    ] as const) {
      expect(titleOf(name), name).toBe(title);
    }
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
        for (const { id: param, min, max } of paramsOf(id as FamilyId, form.id)) {
          const value = two.params[param] as number;
          expect(value >= min && value <= max, `${id}/${form.id} ${param}: ${value}`).toBe(true);
        }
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

describe('sheets worked out once', () => {
  it('stay the same objects until something about them changes', () => {
    const make = sheetMaker();
    const doc = album('palette');
    const [one, two] = [make(doc, nth(doc, 1)), make(doc, nth(doc, 2))];
    const named = setSheetDetail(doc, 's2', 'title', 'Other');
    expect(make(named, nth(named, 2))).toBe(two);
    expect(make(named, nth(named, 1))).not.toBe(one);
    expect(make(named, nth(named, 1)).name).toBe('Other');
    const wide = { ...named, page: { ...named.page, margin: 3 } };
    expect(make(wide, nth(wide, 2)).page.margin).toBe(3);
    const free = setVary(wide, 'palette', false);
    expect(make(free, nth(free, 2)).palette).toEqual(free.palette);
  });

  it('offers only words that something shows', () => {
    const ids = (doc: Doc) => detailsShown(doc).map(({ id }) => id);
    expect(ids(openingDoc())).toContain('artist');
    expect(ids({ ...openingDoc(), objects: [] })).toEqual(['title']);
    const doc = { ...openingDoc(), objects: [] };
    const label = newText(doc, 9, 9, { text: 'No. {catalogue}' });
    expect(ids(insert(doc, [label]))).toEqual(['title', 'catalogue']);
    expect(ids(insert(doc, [{ ...label, hidden: true }]))).toEqual(['title']);
  });
});

describe('a contact sheet', () => {
  it('gives sheets the most room there is, without any of them meeting', () => {
    const room = { width: 392, height: 254 };
    for (const ratio of [0.2, Math.SQRT1_2, 1, 1.6, 5]) {
      for (const count of [1, 2, 5, 12, 47, 200]) {
        const cells = cellsFor(count, ratio, room, { gap: 4, words: 6 });
        const { columns, rows, width, height, across, down } = cells;
        expect(columns * rows).toBeGreaterThanOrEqual(count);
        expect(width / height).toBeCloseTo(ratio);
        expect(width).toBeGreaterThan(2);
        expect(across - width).toBeGreaterThan(3.99);
        expect((columns - 1) * across + width).toBeLessThan(room.width + 1e-6);
        expect(rows * down - 4).toBeLessThan(room.height + 1e-6);
      }
    }
  });

  it('carries a whole sheet, with what is inside its groups', () => {
    const doc = insert(openingDoc(), [newText(openingDoc(), 20, 20, { text: 'Mine' })]);
    const { scene } = see(doc);
    const leaves = (nodes: readonly SceneNode[]): SceneNode[] =>
      nodes.flatMap((node) =>
        node.kind === 'branch' ? leaves([...(node.mask ?? []), ...node.children]) : [node],
      );
    const near = (one: SceneNode, want: readonly number[]) =>
      boundsOf(one).forEach((value, at) => {
        expect(value).toBeCloseTo(want[at] as number, 6);
      });
    const node = placed(scene, 'sheet-1', 30, 40, 0.1);
    if (node.kind !== 'branch') throw new Error(node.kind);
    const [paper, ...rest] = leaves(node.children);
    near(paper as SceneNode, [30, 40, 30 + scene.width / 10, 40 + scene.height / 10]);
    const before = leaves(scene.nodes);
    expect(rest).toHaveLength(before.length);
    rest.forEach((leaf, i) => {
      const [x0, y0, x1, y1] = boundsOf(before[i] as SceneNode);
      const want = [30 + x0 / 10, 40 + y0 / 10, 30 + x1 / 10, 40 + y1 / 10];
      near(leaf, want);
    });
  });

  it('prints number, title and artist under every sheet, on one line each', async () => {
    const long = `A title that goes on${' and on'.repeat(40)}`;
    const doc = setSheetDetail(album(), 's2', 'title', long);
    const docs = sheetsOf(doc).map((one) => sheetOf(doc, one));
    const { doc: board, cells, spots } = boardDoc(doc, docs);
    const words = board.objects.flatMap((one) => (one.kind === 'text' ? [one.style] : []));
    const plex = await libraryTypefaces(words);
    const shown = evaluate(board, { faces: plex, sound: () => null, art: () => [] });
    const said = (id: string) => shown.blocks.get(id)?.lines.map(({ text }) => text.trim());
    expect(said('count')).toEqual(['3 sheets']);
    expect(said('title-0')).toEqual(['01  Ballast']);
    expect(said('title-1')).toHaveLength(1);
    expect(said('title-1')?.[0]).toMatch(/^02 {2}A title that .*…$/);
    expect(said('artist-0')).toEqual(['Soundprint demo']);
    expect(shown.objects.has('artist-1')).toBe(false);
    expect(spots).toHaveLength(3);
    for (const { x, y } of spots) {
      expect(x + cells.width).toBeLessThanOrEqual(420 - 14 + 1e-6);
      expect(y + cells.height).toBeLessThan(297 - 14);
    }
    expect('series' in board).toBe(false);
  });
});

describe('keeping the sheets as documents', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('counts the one that was being written when it was stopped', async () => {
    // A small picture goes with each, which cannot be drawn here.
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    const session = {
      retry: () => {},
      completeOf: async () => ({ scene: { width: 10, height: 10 } }),
      pictures: { get: () => undefined },
    } as unknown as Session;
    for (const during of [1, 2, 3]) {
      const stop = new AbortController();
      let written = 0;
      const add = async () => {
        if (written + 1 === during) stop.abort();
        await new Promise((resolve) => setTimeout(resolve, 1));
        written++;
        return `id${written}`;
      };
      const keeper = { add } as unknown as Keeper;
      let told = 0;
      const work = keepSheets(
        session,
        keeper,
        album(),
        { signal: stop.signal, onStep: () => {} },
        (count) => {
          told = count;
        },
      );
      await expect(work).rejects.toThrow();
      expect([written, told]).toEqual([during, during]);
    }
  });
});
