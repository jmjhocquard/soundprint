import { beforeAll, describe, expect, it } from 'vitest';
import { openingDoc } from '../src/desk/start.ts';
import { FORMATS } from '../src/doc/formats.ts';
import { LAYOUT_GROUPS, LAYOUTS, layoutOf } from '../src/doc/layouts.ts';
import { readDoc } from '../src/doc/read.ts';
import type { Doc, TextObject } from '../src/doc/types.ts';
import * as act from '../src/editor/actions.ts';
import { edgesOf } from '../src/editor/geometry.ts';
import * as pages from '../src/editor/page.ts';
import { problemsOf, tidy } from '../src/editor/tidy.ts';
import { find } from '../src/editor/tree.ts';
import { type Evaluated, evaluate, leavesOf } from '../src/scene/evaluate.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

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

  it('print no words over each other, whatever the sheet and the title', () => {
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
    const start = pages.setPage(laid(titled('Ballast'), 'centred'), { safe: 40 });
    const next = tidy(start, see(start));
    const tops = ['artist', 'length', 'channels'].map((id) => {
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
