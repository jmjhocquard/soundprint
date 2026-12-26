import { beforeAll, describe, expect, it } from 'vitest';
import { FORMATS } from '../src/doc/formats.ts';
import { LAYOUT_GROUPS, LAYOUTS, layoutOf } from '../src/doc/layouts.ts';
import { readDoc } from '../src/doc/read.ts';
import type { Doc, DocObject, LayoutChoice, TextObject } from '../src/doc/types.ts';
import * as act from '../src/editor/actions.ts';
import { edgesOf } from '../src/editor/geometry.ts';
import * as pages from '../src/editor/page.ts';
import { problemsOf, tidy } from '../src/editor/tidy.ts';
import { find } from '../src/editor/tree.ts';
import { type Evaluated, evaluate, leavesOf } from '../src/scene/evaluate.ts';
import { openingDoc } from '../src/studio/start.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces, libraryTypefaces } from './support/typefaces.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});
const see = (doc: Doc): Evaluated =>
  evaluate(doc, { faces, sound: () => demoMap('ballast'), art: () => [] });
const titled = (title: string, artist = 'Soundprint demo', note = ''): Doc => {
  const doc = openingDoc();
  return { ...doc, details: { ...doc.details, title, artist, note } };
};
const laid = (doc: Doc, id: string) => pages.setLayout(doc, see(doc), id);

describe('the layouts', () => {
  it('are each in one group, under a name of their own', () => {
    const grouped = LAYOUT_GROUPS.flatMap(({ layouts }) => layouts);
    expect([...grouped].sort()).toEqual(LAYOUTS.map(({ id }) => id).sort());
    expect(new Set(LAYOUTS.map(({ name }) => name)).size).toBe(LAYOUTS.length);
  });

  it('print no words over each other, whatever the sheet and the title', {
    timeout: 120_000,
  }, () => {
    const docs = [
      titled('Ballast'),
      titled('A Very Long Title for One Small Piece', 'An Artist with a Long Name', 'Side A, 1998'),
      titled('Io'),
    ];
    const found: string[] = [];
    for (const { id: layout } of LAYOUTS) {
      for (const start of docs) {
        for (const { id } of FORMATS) {
          for (const wide of [false, true]) {
            let doc = laid(start, layout);
            doc = pages.setFormat(doc, see(doc), id, 'reflow');
            if (wide) doc = pages.turnPage(doc, see(doc), 'reflow');
            for (const { kind, ids } of problemsOf(doc, see(doc))) {
              found.push(`${layout} ${id} ${wide ? 'wide' : 'tall'} ${kind} ${ids.join(' ')}`);
            }
          }
        }
      }
    }
    expect([...new Set(found)]).toEqual([]);
  });

  it('keep the tails of a title on a sheet as low as a banner', async () => {
    const arabic = await libraryTypefaces([{ font: 'noto-sans-arabic', italic: false, axes: {} }]);
    const seen = (doc: Doc) => evaluate(doc, { faces: arabic, sound: () => null, art: () => [] });
    const start = titled('موسيقى الليل الطويل في المدينة القديمة');
    const doc: Doc = {
      ...start,
      objects: start.objects.flatMap((one): DocObject[] =>
        one.role === 'title' && one.kind === 'text'
          ? [{ ...one, style: { ...one.style, font: 'noto-sans-arabic', axes: {} } }]
          : one.kind === 'text'
            ? []
            : [one],
      ),
    };
    for (const { id } of LAYOUTS) {
      const chosen = pages.setLayout(doc, seen(doc), id);
      const banner = pages.setSize(chosen, seen(chosen), { width: 500, height: 100 }, 'reflow');
      const { objects, blocks } = seen(banner);
      const title = objects.get('title');
      const block = blocks.get('title');
      if (!title || title.hidden || !block || title.place.turn !== 0) continue;
      const foot = title.place.y - title.place.height / 2 + block.height + block.depth;
      expect(foot, id).toBeLessThanOrEqual(100);
      // What was printed by 2.0 stays where it was.
      const old = { ...banner, layout: { ...(banner.layout as LayoutChoice), rules: 2 } };
      if (id === 'plate') {
        expect(seen(old).objects.get('title')?.place.y).toBeGreaterThan(title.place.y);
      }
    }
  });

  it('keep a long title a title, with its lines at one distance', () => {
    const long = 'Von Bremerhaven nach Göteborg, zweiter Teil';
    // On a mat, a label or a ring the title is meant to be small.
    const quiet = ['mat', 'caption', 'round', 'spine', 'obi', 'label', 'open', 'bare'];
    for (const { id: layout } of LAYOUTS) {
      for (const wide of [false, true]) {
        let doc = laid({ ...titled(long), layout: null }, layout);
        expect(doc.layout?.rules).toBe(3);
        if (wide) doc = pages.turnPage(doc, see(doc), 'reflow');
        const block = see(doc).blocks.get('title');
        if (!block?.lines.length) continue;
        const gaps = block.lines.slice(1).map(({ y }, i) => y - (block.lines[i]?.y ?? 0));
        for (const gap of gaps) expect(gap, layout).toBeCloseTo(gaps[0] as number, 6);
        if (quiet.includes(layout)) continue;
        const small = 0.0165 * Math.min(doc.page.width, doc.page.height);
        expect(block.size / small, `${layout} ${wide ? 'wide' : 'tall'}`).toBeGreaterThan(3.4);
      }
    }
  });

  it('bring the solid area they need, and hide it where it has no part', () => {
    const doc = laid(titled('Ballast'), 'band');
    const kinds = doc.objects.map(({ role }) => role);
    expect(kinds.indexOf('panel')).toBeGreaterThan(kinds.indexOf('art'));
    expect(kinds.indexOf('panel')).toBeLessThan(kinds.indexOf('title'));
    expect(see(doc).objects.get('panel')?.hidden).toBeFalsy();
    expect((see(doc).objects.get('title') as TextObject).fill).toBe('paper');
    const next = laid(doc, 'plate');
    expect(see(next).objects.get('panel')?.hidden).toBe(true);
    expect(laid(next, 'obi').objects).toHaveLength(doc.objects.length);
    // Only the label has a rim of paper around it.
    expect(laid(next, 'label').objects).toHaveLength(doc.objects.length + 1);
    expect(readDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ ok: true, doc, notes: [] });
  });

  it('leave out what "Select all" then leaves alone', () => {
    const doc = laid(titled('Ballast'), 'band');
    expect(act.all(doc, see(doc), null)).toContain('panel');
    const next = laid(doc, 'plate');
    expect(next.objects.map(({ id }) => id)).toContain('panel');
    const all = act.all(next, see(next), null);
    expect(all).not.toContain('panel');
    expect(all).toContain('title');
  });

  it('take the ring of the title away again', () => {
    const doc = laid(titled('Ballast'), 'round');
    expect((see(doc).objects.get('title') as TextObject).curve?.kind).toBe('circle');
    const free = pages.setLayout(doc, see(doc), null);
    expect(readDoc(JSON.parse(JSON.stringify(free)))).toMatchObject({ ok: true, notes: [] });
    const next = laid(free, 'masthead');
    expect((see(next).objects.get('title') as TextObject).curve).toBeUndefined();
  });

  it('can be left for an empty sheet', () => {
    const doc = pages.emptied(titled('Ballast'));
    expect(doc.objects).toEqual([]);
    expect(doc.layout).toBeNull();
    expect(pages.emptied(doc)).toBe(doc);
    expect(see(doc).notices).toEqual([]);
  });

  it('are found by their id', () => {
    expect(layoutOf('masthead')?.name).toBe('Masthead');
    expect(layoutOf('nothing')).toBeUndefined();
  });
});

describe('the artist in a size of its own', () => {
  const sizeOf = (doc: Doc, id: string) => {
    const object = see(doc).objects.get(id) as TextObject;
    return object.style.size / (0.0165 * Math.min(doc.page.width, doc.page.height));
  };

  it('is one of the small lines until a sheet asks for more', () => {
    // The sheet the studio opens with does ask for more.
    const { artist: _, ...layout } = titled('Ballast').layout as LayoutChoice;
    for (const { id } of LAYOUTS) {
      const doc = laid({ ...titled('Ballast'), layout }, id);
      if (see(doc).objects.get('artist')?.hidden) continue;
      expect(sizeOf(doc, 'artist'), id).toBeCloseTo(1, 6);
      // Asked for the size it has anyway, nothing moves.
      const same = see(pages.tuneLayout(doc, { artist: 1 }));
      expect([...same.objects.values()], id).toEqual([...see(doc).objects.values()]);
    }
  });

  it('stands out in every layout, and gets in nobody’s way', { timeout: 120_000 }, () => {
    const names = ['Soundprint demo', 'Orquesta Sinfónica Nacional'];
    const found: string[] = [];
    for (const { id: layout } of LAYOUTS) {
      for (const name of names) {
        for (const { id } of FORMATS) {
          for (const wide of [false, true]) {
            for (const artist of [2.2, 4]) {
              let doc = pages.tuneLayout(laid(titled('Ballast', name, 'Side A'), layout), {
                artist,
              });
              doc = pages.setFormat(doc, see(doc), id, 'reflow');
              if (wide) doc = pages.turnPage(doc, see(doc), 'reflow');
              for (const { kind, ids } of problemsOf(doc, see(doc))) {
                found.push(`${layout} ${id} ${wide ? 'wide' : 'tall'} ${artist} ${kind} ${ids}`);
              }
            }
          }
        }
      }
      const doc = pages.tuneLayout(laid(titled('Ballast'), layout), { artist: 2.2 });
      if (!see(doc).objects.get('artist')?.hidden) {
        expect(sizeOf(doc, 'artist'), layout).toBeGreaterThan(1.2);
        expect(sizeOf(doc, 'length'), layout).toBeCloseTo(1, 6);
      }
    }
    expect([...new Set(found)]).toEqual([]);
  });

  it('gives way before a name is cut', () => {
    const name = 'Orquesta Sinfónica Nacional de la Ciudad de México';
    const small = pages.tuneLayout(laid(titled('Ballast', name), 'columns'), { artist: 1 });
    const large = pages.tuneLayout(small, { artist: 4 });
    // Where the small size holds the whole name, the large one does too.
    for (const doc of [small, large]) {
      expect(see(doc).blocks.get('artist')?.overflows).toBe(false);
    }
    expect(sizeOf(large, 'artist')).toBeLessThan(4);
    expect(sizeOf(large, 'artist')).toBeGreaterThanOrEqual(1);
  });

  it('is kept in the file, and left out where there is none', () => {
    const plain = laid(titled('Ballast'), 'plate');
    const large = pages.tuneLayout(plain, { artist: 2.2 });
    for (const doc of [plain, large]) {
      expect(readDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ ok: true, doc, notes: [] });
    }
    const wrong = { ...large, layout: { ...large.layout, artist: 90 } };
    const read = readDoc(JSON.parse(JSON.stringify(wrong)));
    expect(read.ok && read.doc.layout?.artist).toBe(4);
    expect(read.ok && read.notes).toHaveLength(1);
  });
});

describe('words in each other’s way', () => {
  it('are found and moved apart, each as little as will do', () => {
    const doc = laid(titled('Ballast'), 'plate');
    const shown = see(doc);
    const at = (from: Evaluated, id: string) =>
      (from.objects.get(id) as { place: { x: number; y: number } }).place;
    const [title, artist] = [at(shown, 'title'), at(shown, 'artist')];
    const over = act.move(doc, shown, ['artist'], title.x - artist.x, title.y - artist.y);
    expect(problemsOf(over, see(over))).toEqual([{ kind: 'over', ids: ['title', 'artist'] }]);
    const better = tidy(over, see(over));
    expect(problemsOf(better, see(better))).toEqual([]);
    // The title is part of the layout, so it is the other one that goes.
    expect(find(better, 'title')).toEqual(find(over, 'title'));
  });

  it('are brought back onto the sheet, and inside its safe area', () => {
    const start = laid(titled('Ballast'), 'plate');
    const off = act.move(start, see(start), ['title'], -60, 0);
    expect(problemsOf(off, see(off)).some(({ kind }) => kind === 'edge')).toBe(true);
    const back = tidy(off, see(off));
    expect(problemsOf(back, see(back))).toEqual([]);
    const safe = pages.setPage(back, { safe: 30 });
    expect(problemsOf(safe, see(safe)).length).toBeGreaterThan(0);
    const inside = tidy(safe, see(safe));
    const { place } = see(inside).objects.get('title') as TextObject;
    expect(edgesOf(place).left).toBeGreaterThanOrEqual(29.9);
  });

  it('stay on one line where they were on one', () => {
    const small = pages.tuneLayout(titled('Ballast'), { artist: 1 });
    const start = pages.setPage(laid(small, 'centred'), { safe: 40 });
    const next = tidy(start, see(start));
    const tops = ['artist', 'length', 'pulse'].map((id) => {
      const { place } = see(next).objects.get(id) as TextObject;
      return edgesOf(place).top;
    });
    expect(next).not.toBe(start);
    for (const top of tops) expect(top).toBeCloseTo(tops[0] as number, 6);
    expect(problemsOf(next, see(next))).toEqual([]);
    // The title made room for them, and no more than that.
    const [was, is] = [start, next].map((doc) => see(doc).objects.get('title')?.place.y ?? 0);
    expect(Math.abs((is as number) - (was as number))).toBeLessThan(40);
  });

  it('change nothing on a sheet that is in order', () => {
    const doc = laid(titled('Ballast'), 'index');
    expect(tidy(doc, see(doc))).toBe(doc);
    expect(leavesOf(doc.objects).every(({ auto }) => auto)).toBe(true);
  });
});
