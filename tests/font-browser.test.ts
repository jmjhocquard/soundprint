import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { fromClassic } from '../src/doc/classic.ts';
import { readDoc } from '../src/doc/read.ts';
import type { Doc, Leaf, TextObject } from '../src/doc/types.ts';
import { newText } from '../src/editor/make.ts';
import * as type from '../src/editor/type.ts';
import { CATALOGUE, FAMILIES } from '../src/fonts/catalogue.ts';
import {
  COLLECTIONS,
  canWrite,
  choose,
  foundriesOf,
  NO_WISH,
  PAIRINGS,
  partnersOf,
  SCRIPT_NAMES,
  STYLES,
  scriptsOf,
} from '../src/fonts/collections.ts';
import { unpackFont } from '../src/fonts/container.ts';
import { FontLibrary } from '../src/fonts/library.ts';
import { isLocal, joined, MOST_FONT_BYTES, readLocalFont } from '../src/fonts/local.ts';
import { evaluate } from '../src/scene/evaluate.ts';
import { NotReadyError, Session } from '../src/studio/session.ts';
import { readTaste, withLiked, withUsed } from '../src/studio/useTaste.ts';
import { FontError } from '../src/text/engine.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { PRESETS } from '../src/v1/presets.ts';
import { openingSettings } from '../src/v1/settings.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

const FONTS = fileURLToPath(new URL('../public/fonts/', import.meta.url));
const LISTED = CATALOGUE.filter(({ tags }) => !tags.includes('Fallback'));
const NO_TASTE = { liked: [], recent: [] };
const known = (id: string) => {
  const family = CATALOGUE.find((one) => one.id === id);
  if (!family) throw new Error(`There is no font ${id}.`);
  return family;
};
const bytesOf = (path: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(readFileSync(FONTS + path));
const fileOf = (bytes: BlobPart, name: string) => new File([bytes], name);
const sheet = (): Doc =>
  fromClassic(
    openingSettings({ title: 'Ballast', artist: 'Someone', note: 'Side A' }, PRESETS[1]?.id ?? ''),
    { id: 'ballast', name: 'ballast.wav' },
  );

describe('what the font browser sorts by', () => {
  it('names only fonts that are there', () => {
    const lists = [
      ...COLLECTIONS.map(({ fonts }) => fonts),
      ...PAIRINGS.map(({ title, text }) => [title, text]),
    ];
    for (const list of lists) {
      expect(new Set(list).size).toBe(list.length);
      for (const id of list) expect(LISTED.map((family) => family.id)).toContain(id);
    }
    expect(new Set(COLLECTIONS.map(({ id }) => id)).size).toBe(COLLECTIONS.length);
  });

  it('has a place for every style and every language of the library, and none that is empty', () => {
    const tags = new Set(LISTED.flatMap((family) => family.tags));
    expect(STYLES.map(({ tag }) => tag).sort()).toEqual([...tags].sort());
    const scripts = new Set(LISTED.flatMap((family) => family.scripts));
    for (const script of scripts) expect(SCRIPT_NAMES).toHaveProperty(script);
    expect(new Set(scriptsOf(LISTED).map(({ id }) => id))).toEqual(scripts);
    for (const { many, name } of foundriesOf(LISTED)) {
      expect(many).toBeGreaterThan(1);
      expect(choose(LISTED, { ...NO_WISH, foundry: name }, NO_TASTE)).toHaveLength(many);
    }
  });

  it('can show the licence and the name of every font', () => {
    for (const { id } of CATALOGUE) {
      expect(existsSync(`${FONTS}${id}/LICENSE.txt`), id).toBe(true);
      expect(existsSync(`${FONTS}${id}/name.svg`), id).toBe(true);
    }
  });

  it('draws samples in the cut that the name is drawn in', () => {
    const { families } = JSON.parse(
      readFileSync(new URL('../scripts/fonts/sources.json', import.meta.url), 'utf8'),
    ) as { families: { id: string; show?: Record<string, number> }[] };
    for (const { id, show = {} } of families) {
      const { italic = 0, ...axes } = show;
      expect(known(id).show, id).toEqual({ italic: italic === 1, axes });
    }
  });
});

describe('choosing', () => {
  const ids = (wish: Partial<typeof NO_WISH>, taste: Parameters<typeof choose>[2] = NO_TASTE) =>
    choose(LISTED, { ...NO_WISH, ...wish }, taste).map(({ id }) => id);

  it('finds by name, maker, foundry and style, without accents or order', () => {
    expect(ids({ query: 'GROTESK space' })).toEqual(['space-grotesk']);
    expect(ids({ query: 'velvetyne' }).length).toBeGreaterThan(20);
    expect(ids({ query: 'sebastien marchal' })).toContain('commune-nuit-debout');
    expect(ids({ query: 'monospace bitmap' })).toContain('departure-mono');
    expect(ids({ query: 'no such thing' })).toEqual([]);
    expect(ids({ query: '  ' })).toHaveLength(LISTED.length);
  });

  it('combines a place on the rail with a language', () => {
    const cyrillic = ids({ tag: 'Monospace', script: 'cyrillic' });
    expect(cyrillic.length).toBeGreaterThan(2);
    for (const id of cyrillic) {
      expect(known(id).tags).toContain('Monospace');
      expect(known(id).scripts).toContain('cyrillic');
    }
    expect(ids({ shelf: 'variable' })).toContain('fraunces');
    expect(ids({ shelf: 'variable' })).not.toContain('anton');
    expect(ids({ shelf: 'independent' }).every((id) => known(id).independent)).toBe(true);
  });

  it('keeps the order of a list made by hand, and of the last ones used', () => {
    const [first] = COLLECTIONS;
    expect(ids({ collection: first?.id ?? '' })).toEqual(first?.fonts);
    const recent = ['syne', 'anton', 'gloock'];
    expect(ids({ shelf: 'recent' }, { liked: [], recent })).toEqual(recent);
    expect(ids({ shelf: 'liked' }, { liked: recent, recent: [] })).toEqual([
      ...['anton', 'gloock', 'syne'],
    ]);
  });

  it('knows both partners of a pairing', () => {
    expect(partnersOf('gloock').map(({ id }) => id)).toEqual(['instrument-sans']);
    expect(partnersOf('work-sans').map(({ id }) => id)).toEqual(['abril-fatface', 'savate']);
  });
});

describe('what a person likes', () => {
  it('survives anything that is stored under its key', () => {
    for (const text of [null, '', '{', 'null', '7', '[]', '{"liked":7}', '{"liked":{"a":1}}']) {
      expect(readTaste(text)).toEqual(NO_TASTE);
    }
    const long = 'x'.repeat(300);
    expect(readTaste(JSON.stringify({ liked: ['a', 'a', 7, null, long], recent: ['b'] }))).toEqual({
      ...{ liked: ['a'], recent: ['b'] },
    });
  });

  it('holds the last ones first, once each, and not more than fit a list', () => {
    let taste = readTaste(null);
    for (let i = 0; i < 40; i++) taste = withUsed(taste, `font-${i}`);
    taste = withUsed(taste, 'font-30');
    expect(taste.recent.slice(0, 3)).toEqual(['font-30', 'font-39', 'font-38']);
    expect(taste.recent).toHaveLength(24);
    taste = withLiked(withLiked(taste, 'a', true), 'a', true);
    expect(taste.liked).toEqual(['a']);
    expect(withLiked(taste, 'a', false).liked).toEqual([]);
    expect(readTaste(JSON.stringify(taste))).toEqual(taste);
  });
});

describe('a font from a file', () => {
  it('is read from WOFF2 and from what is inside it, whatever the file is called', async () => {
    const packed = bytesOf('gloock/Gloock-Regular.woff2');
    const open = await unpackFont(packed.buffer);
    for (const [bytes, name] of [
      [packed, 'thing.txt'],
      [open, 'thing.ttf'],
    ] as const) {
      const { family, face, font } = await readLocalFont(fileOf(bytes, name));
      expect(family).toMatchObject({
        ...{ id: 'local:Gloock', name: 'Gloock', independent: false, symbols: false },
      });
      expect(family.scripts).toEqual(expect.arrayContaining(['latin', 'latin-western']));
      expect(family.licence).toMatch(/Open Font License/i);
      expect(face).toMatchObject({ weight: 400, files: [name] });
      expect(isLocal(family.id)).toBe(true);
      expect(font.covers(0x41)).toBe(true);
    }
  });

  it('keeps the axes and names the weights of a variable font', async () => {
    const { family, face } = await readLocalFont(
      fileOf(bytesOf(known('big-shoulders').faces[0].files[0] as string), 'b.woff2'),
    );
    expect(face.weight).toBeUndefined();
    expect(face.axes?.map(({ tag }) => tag).sort()).toEqual(['opsz', 'wght']);
    expect(family.weights).toMatchObject({ Regular: 400, Black: 900 });
    expect(type.cutsOf(family).map(({ name }) => name)).toContain('Bold');
  });

  it('is refused with a reason when it is none, or only a part of one', async () => {
    const packed = bytesOf('gloock/Gloock-Regular.woff2');
    const open = await unpackFont(packed.buffer);
    const refused = async (bytes: BlobPart, why: RegExp) => {
      const error = await readLocalFont(fileOf(bytes, 'x.ttf')).then(
        () => null,
        (reason) => reason,
      );
      expect(error).toBeInstanceOf(FontError);
      expect(error.message).toMatch(why);
    };
    await refused('', /too short/);
    await refused('Dear reader, this is a letter and no font.', /not a TTF/);
    await refused(packed.slice(0, packed.length / 2), /damaged/);
    for (const share of [0.2, 0.5, 0.9, 0.99]) {
      await refused(open.slice(0, open.byteLength * share), /damaged/);
    }
    // The right beginning, then noise.
    const noise = new Uint8Array(4096).map((_, i) => (i * 73 + 11) % 256);
    noise.set([0, 1, 0, 0]);
    await refused(noise, /damaged|cannot|can be read/);
    const large = { size: MOST_FONT_BYTES + 1, name: 'large.ttf' } as File;
    await expect(readLocalFont(large)).rejects.toThrow('too large');
  });

  it('joins its other cuts, and takes the place of the same one', async () => {
    const barlow = known('barlow').faces.filter(({ italic }) => !italic);
    expect(barlow.length).toBeGreaterThan(2);
    const [one, two] = (await Promise.all(
      barlow
        .slice(0, 2)
        .map(({ files }) => readLocalFont(fileOf(bytesOf(files[0] as string), 'b.woff2'))),
    )) as [Awaited<ReturnType<typeof readLocalFont>>, Awaited<ReturnType<typeof readLocalFont>>];
    // Files of one family may give their names in different ways.
    const second = { ...two.family, id: one.family.id };
    const both = joined(one.family, second);
    expect(both.faces).toHaveLength(2);
    expect(both.faces.map(({ weight }) => weight)).toEqual(
      [one.face.weight, two.face.weight].sort((a, b) => (a ?? 0) - (b ?? 0)),
    );
    const again = { ...one.family, faces: [{ ...one.face, bytes: 1 }] as const };
    const replaced = joined(both, again);
    expect(replaced.faces).toHaveLength(2);
    expect(replaced.faces.filter(({ bytes }) => bytes === 1)).toHaveLength(1);
    expect(joined(undefined, one.family)).toBe(one.family);
  });
});

describe('a font on the sheet', () => {
  let faces: Typefaces;
  beforeAll(async () => {
    faces = await classicTypefaces();
  });
  const see = (doc: Doc) =>
    evaluate(doc, { faces, sound: () => demoMap('ballast'), art: () => [] });
  const textsIn = (doc: Doc) =>
    [...see(doc).objects.values()].filter((leaf): leaf is TextObject => leaf.kind === 'text');

  it('sets the title in one of a pair and all other words in the other', () => {
    const doc = sheet();
    const paired = type.setPair(doc, see(doc), known('gloock'), known('instrument-sans'));
    const texts = textsIn(paired);
    expect(texts.length).toBeGreaterThan(2);
    for (const { role, style } of texts) {
      expect(style.font).toBe(role === 'title' ? 'gloock' : 'instrument-sans');
    }
    // What the layout decides, it still decides.
    expect(paired.layout).toEqual(doc.layout);
  });

  it('takes the largest words for the title when there is none, and leaves locked ones', () => {
    const base = sheet();
    const text = (size: number, change: Partial<TextObject> = {}): Leaf => {
      const made = newText(base, 50, 50);
      return { ...made, id: `t${size}`, style: { ...made.style, size }, ...change } as Leaf;
    };
    const doc: Doc = {
      ...base,
      layout: null,
      objects: [
        text(8),
        text(30),
        text(12),
        text(60, { locked: true }),
        text(90, { hidden: true }),
      ],
    };
    const paired = type.setPair(doc, see(doc), known('gloock'), known('instrument-sans'));
    const fonts = paired.objects.map((object) => object.kind === 'text' && object.style.font);
    const locked = (doc.objects[3] as TextObject).style.font;
    expect(fonts).toEqual([
      ...['instrument-sans', 'gloock', 'instrument-sans'],
      ...[locked, 'instrument-sans'],
    ]);
  });

  it('is kept by name in a document, and an export says when it is not there', async () => {
    const doc = type.setPair(...([sheet(), see(sheet())] as const), known('instrument-sans'), {
      ...known('gloock'),
      id: 'local:My Own',
    });
    expect(readDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ ok: true, doc, notes: [] });
    const session = new Session(doc, {
      library: new FontLibrary(FAMILIES, async (path) => bytesOf(path).buffer),
      art: () =>
        ({
          ...{ get: () => [], earlier: () => undefined, failed: () => false },
          ...{ want: () => {}, addSound: () => {} },
        }) as never,
      fetch: async () => ({ name: 'ballast', map: demoMap('ballast') }),
    });
    const wrong = await session.complete().then(
      () => null,
      (reason) => reason,
    );
    expect(wrong).toBeInstanceOf(NotReadyError);
    expect(wrong.message).toContain('My Own is not here');
    // Once its file is there, everything is.
    const own = await session.addFont(fileOf(bytesOf('gloock/Gloock-Regular.woff2'), 'g.woff2'));
    expect(session.ownFonts).toEqual([own]);
    expect(session.family(own.id)).toBe(own);
    expect(session.fontFile(own.faces[0])).toBeInstanceOf(ArrayBuffer);
    session.editor.edit('Change font', (now, seen) =>
      type.setPair(now, seen, known('instrument-sans'), own),
    );
    const { shown } = await session.complete();
    expect(shown.notices.filter(({ kind }) => kind === 'font')).toEqual([]);
  });
});

describe('the samples of the fonts', () => {
  it('know which words a font has no letters for', () => {
    expect(canWrite(known('anton'), 'Night, 1984!')).toBe(true);
    expect(canWrite(known('anton'), 'ليلة')).toBe(false);
    expect(canWrite(known('anton'), 'Night ночь')).toBe(
      known('anton').scripts.includes('cyrillic'),
    );
    expect(canWrite(known('noto-sans-sc'), '夜')).toBe(true);
    // A file of one's own says nothing about its scripts, so it is tried.
    expect(canWrite({ scripts: [] }, 'ليلة')).toBe(true);
  });
});
