import { beforeAll, describe, expect, it } from 'vitest';
import { fromClassic } from '../src/doc/classic.ts';
import { FORMATS } from '../src/doc/formats.ts';
import { LAYOUTS } from '../src/doc/layouts.ts';
import type { Strategy } from '../src/doc/page.ts';
import { readDoc } from '../src/doc/read.ts';
import type { Doc, Leaf } from '../src/doc/types.ts';
import * as act from '../src/editor/actions.ts';
import { edgesOf } from '../src/editor/geometry.ts';
import { newImage, newShape, newTexture } from '../src/editor/make.ts';
import * as pages from '../src/editor/page.ts';
import { group } from '../src/editor/tree.ts';
import { type Evaluated, evaluate, leavesOf } from '../src/scene/evaluate.ts';
import { PRESETS } from '../src/sheet/presets.ts';
import { openingSettings } from '../src/studio/settings.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});
const see = (doc: Doc): Evaluated =>
  evaluate(doc, { faces, sound: () => demoMap('ballast'), art: () => [] });
const sheet = (index = 1): Doc =>
  fromClassic(
    openingSettings(
      { title: 'Ballast', artist: 'Someone', note: 'Side A' },
      PRESETS[index]?.id ?? '',
    ),
    { id: 'ballast', name: 'ballast.wav' },
  );
/** A sheet on which a person has moved the title. */
const touched = (): Doc => {
  const doc = sheet();
  return act.move(doc, see(doc), ['title'], 12, 20);
};
const places = (doc: Doc) =>
  new Map([...see(doc).objects].map(([id, { place, hidden }]) => [id, hidden ? null : place]));
const STRATEGIES: readonly Strategy[] = ['reflow', 'pin', 'scale'];

describe('the size of a sheet', () => {
  it.each(STRATEGIES)('goes through every format and back without drift: %s', (strategy) => {
    const start = touched();
    const before = places(start);
    let doc = start;
    for (const { id } of FORMATS) doc = pages.setFormat(doc, see(doc), id, strategy);
    for (let i = 0; i < 6; i++) doc = pages.turnPage(doc, see(doc), strategy);
    doc = pages.setFormat(doc, see(doc), start.page.format, strategy);
    expect(doc.page.width).toBeCloseTo(start.page.width, 9);
    for (const [id, place] of places(doc)) {
      const was = before.get(id);
      if (!place || !was) expect(place, id).toBe(was);
      else
        for (const key of ['x', 'y', 'width', 'height', 'turn'] as const) {
          expect(place[key], `${id} ${key}`).toBeCloseTo(was[key], 6);
        }
    }
  });

  it('keeps everything the layout places on the sheet, in every format and both ways round', () => {
    for (const { id: layout } of LAYOUTS) {
      for (const { id } of FORMATS) {
        for (const wide of [false, true]) {
          let doc = pages.setLayout(sheet(), see(sheet()), layout);
          doc = pages.setFormat(doc, see(doc), id, 'reflow');
          if (wide) doc = pages.turnPage(doc, see(doc), 'reflow');
          const { width, height } = doc.page;
          for (const leaf of see(doc).objects.values()) {
            if (leaf.hidden || leaf.kind !== 'text') continue;
            const { left, top, right, bottom } = edgesOf(leaf.place);
            const what = `${layout} ${id} ${wide} ${leaf.id}`;
            const slack = Math.min(width, height) * 0.01;
            expect(left, what).toBeGreaterThan(-slack);
            expect(top, what).toBeGreaterThan(-slack);
            expect(right, what).toBeLessThan(width + slack);
            expect(bottom, what).toBeLessThan(height + slack);
          }
        }
      }
    }
  });

  it('is turned with the sheet, and shown in the unit of its format', () => {
    const wide = pages.turnPage(sheet(), see(sheet()), 'reflow');
    expect(pages.isWide(wide)).toBe(true);
    const next = pages.setFormat(wide, see(wide), 'full-hd', 'reflow');
    expect(next.page).toMatchObject({ width: 508, height: 285.75, unit: 'px', format: 'full-hd' });
    expect(pages.setFormat(next, see(next), 'nothing', 'reflow')).toBe(next);
  });

  it('stays within what can be drawn, and what is typed goes before the other side', () => {
    const doc = sheet();
    const size = (part: { width?: number; height?: number }) => {
      const { width, height } = pages.setSize(doc, see(doc), part, 'reflow').page;
      return [width, height];
    };
    expect(size({ width: 100 })).toStrictEqual([100, doc.page.height]);
    expect(size({ width: 1 })).toStrictEqual([5, 100]);
    expect(size({ height: 1 })).toStrictEqual([100, 5]);
    expect(size({ width: 1e9 })[0]).toBe(10_000);
    for (const part of [{ width: 5 }, { height: 5 }, { width: 10_000 }]) {
      const next = pages.setSize(doc, see(doc), part, 'reflow');
      const read = readDoc(JSON.parse(JSON.stringify(next)));
      expect(read.ok && read.notes).toStrictEqual([]);
      expect(() => see(next)).not.toThrow();
    }
  });
});

describe('the layout', () => {
  it('can be left, with everything where it was, and taken up again', () => {
    const doc = touched();
    const free = pages.setLayout(doc, see(doc), null);
    expect(free.layout).toBeNull();
    for (const [id, place] of places(free)) {
      const was = places(doc).get(id);
      if (place && was) expect(place.x, id).toBeCloseTo(was.x, 9);
      else expect(place, id).toBe(was);
    }
    const again = pages.setLayout(free, see(free), 'index');
    expect(again.layout?.id).toBe('index');
    expect(leavesOf(again.objects).every(({ role, auto }) => !role || auto)).toBe(true);
  });

  it('changes around what was placed by hand', () => {
    const doc = touched();
    const next = pages.setLayout(doc, see(doc), 'index');
    expect(places(next).get('title')).toStrictEqual(places(doc).get('title'));
    expect(pages.tuneLayout(next, { title: 0.5 }).layout).toMatchObject({
      id: 'index',
      title: 0.5,
    });
    const all = pages.layAll(next);
    expect(places(all).get('title')).not.toStrictEqual(places(doc).get('title'));
    expect(pages.layAll(all)).toStrictEqual(all);
  });
});

describe('the palette', () => {
  it('is edited one colour at a time, and becomes one of its own', () => {
    const doc = sheet();
    const [first, second, third] = doc.palette.inks as [string, string, string];
    expect(pages.setInk(doc, 1, '#123456').palette).toMatchObject({
      ...{ id: 'custom', paper: doc.palette.paper, inks: [first, '#123456', third] },
    });
    expect(pages.invert(doc).palette).toMatchObject({
      ...{ paper: first, inks: [doc.palette.paper, second, third] },
    });
    expect(pages.rotateInks(doc).palette.inks).toStrictEqual([second, third, first]);
    expect(pages.invert(pages.invert(doc)).palette.inks).toStrictEqual(doc.palette.inks);
  });

  it('has one ink at least and eight at most, and objects survive the loss of theirs', () => {
    let doc = sheet();
    for (let i = 0; i < 9; i++) doc = pages.addInk(doc);
    expect(doc.palette.inks).toHaveLength(8);
    for (let i = 0; i < 9; i++) doc = pages.dropInk(doc, doc.palette.inks.length - 1);
    expect(doc.palette.inks).toHaveLength(1);
    expect(() => see(doc)).not.toThrow();
  });
});

describe('what objects hold to when the sheet changes', () => {
  const SIZES = [
    { width: 594, height: 210 },
    { width: 100, height: 1000 },
    { width: 30, height: 30 },
    { width: 1500, height: 900 },
  ];
  const find = (doc: Doc, id: string) =>
    leavesOf(doc.objects).find((leaf) => leaf.id === id) as Leaf;
  const box = (doc: Doc, id: string) => edgesOf(find(doc, id).place);
  const small = (doc: Doc, id: string, x: number, y: number): Leaf => ({
    ...newShape(doc, 'rect', { x, y, width: 20, height: 10, turn: 0, flipX: false, flipY: false }),
    id,
  });

  it.each(STRATEGIES)('a surface over the whole sheet still covers it: %s', (strategy) => {
    const base = sheet();
    const { width, height } = base.page;
    const texture = newTexture(base);
    const photo: Leaf = {
      ...newImage(base, 'p-1', { width: 300, height: 200 }),
      place: { ...texture.place, width: height, height: width, turn: 90 },
    };
    const start: Doc = { ...base, objects: [...base.objects, texture, photo] };
    let doc = start;
    for (const size of SIZES) {
      doc = pages.setSize(doc, see(doc), size, strategy);
      for (const { id } of [texture, photo]) {
        const { left, right, top, bottom } = box(doc, id);
        const { page } = doc;
        expect(left, id).toBeLessThan(1e-9);
        expect(top, id).toBeLessThan(1e-9);
        expect(right, id).toBeGreaterThan(page.width - 1e-9);
        expect(bottom, id).toBeGreaterThan(page.height - 1e-9);
      }
    }
    const back = pages.setSize(doc, see(doc), { width, height }, strategy);
    expect(find(back, texture.id)).toEqual(texture);
    expect(find(back, photo.id)).toEqual(photo);
  });

  it.each(STRATEGIES)('a surface that runs off the foot goes on doing so: %s', (strategy) => {
    const base: Doc = { ...sheet(), layout: null };
    const { width, height } = base.page;
    const place = { x: width / 2, y: height - 90, width: width / 2, height: 200, turn: 0 };
    const photo: Leaf = {
      ...newImage(base, 'p-1', { width: 300, height: 200 }),
      place: { ...place, flipX: false, flipY: false },
    };
    let doc: Doc = { ...base, objects: [photo] };
    for (const size of SIZES) {
      doc = pages.setSize(doc, see(doc), size, strategy);
      expect(box(doc, photo.id).bottom).toBeGreaterThan(doc.page.height);
    }
  });

  it.each(STRATEGIES)('a group stays together: %s', (strategy) => {
    const base = { ...sheet(), layout: null };
    const { width, height } = base.page;
    // On its own, one would go to the left edge and the other to the middle.
    const one = small(base, 'one', 30, 40);
    const two = small(base, 'two', width / 2, 60);
    const made = group({ ...base, objects: [one, two] }, ['one', 'two']);
    let doc = made.doc;
    for (const size of SIZES) {
      doc = pages.setSize(doc, see(doc), size, strategy);
      const [a, b] = [find(doc, 'one').place, find(doc, 'two').place];
      const scale = a.width / one.place.width;
      expect((b.x - a.x) / scale).toBeCloseTo(two.place.x - one.place.x, 6);
      expect((b.y - a.y) / scale).toBeCloseTo(two.place.y - one.place.y, 6);
      expect(readDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ ok: true, doc, notes: [] });
    }
    doc = pages.setSize(doc, see(doc), { width, height }, strategy);
    expect(doc.objects).toEqual(made.doc.objects);
  });

  it.each(STRATEGIES)('stays a valid document at the most extreme sizes: %s', (strategy) => {
    const base = sheet();
    const texture = newTexture(base);
    const start: Doc = {
      ...pages.setPage(base, { margin: 60, safe: 10, bleed: 5 }),
      grid: { columns: 12, rows: 4, gutter: 6, baseline: 3, shown: true },
      guides: { across: [20, 500], down: [-10] },
      objects: [...base.objects, texture],
    };
    let doc = act.move(start, see(start), ['title'], 12, 20);
    const first = doc;
    const extremes = [
      [5, 100],
      [10_000, 500],
      [5, 5],
      [10_000, 10_000],
      [100, 5],
      [500, 10_000],
      [30, 30],
    ] as const;
    for (const [width, height] of extremes) {
      doc = pages.setSize(doc, see(doc), { width, height }, strategy);
      expect(doc.page).toMatchObject({ width, height });
      const read = readDoc(JSON.parse(JSON.stringify(doc)));
      expect(read, `${width} by ${height}`).toEqual({ ok: true, doc, notes: [] });
      expect(doc.page.margin).toBeLessThan(Math.min(width, height) * 0.3);
      for (const [id, place] of places(doc)) {
        if (!place) continue;
        expect(Number.isFinite(place.x + place.y + place.width + place.height), id).toBe(true);
      }
    }
    const { width, height } = first.page;
    doc = pages.setSize(doc, see(doc), { width, height }, strategy);
    // The stored place of what the layout arranges means nothing, so what is seen is compared.
    expect(places(doc)).toEqual(places(first));
    expect({ ...doc.page, format: '' }).toEqual({ ...first.page, format: '' });
    expect([doc.grid, doc.guides]).toEqual([first.grid, first.guides]);
    expect(find(doc, texture.id)).toEqual(texture);
  });

  it('keeps the distance to the edge a person chose', () => {
    const base: Doc = { ...sheet(), layout: null };
    const wide = { width: base.page.width + 200, height: base.page.height };
    const start: Doc = { ...base, objects: [small(base, 'one', 30, 40)] };
    const x = (to: 'start' | 'middle' | 'end' | 'both') => {
      const doc = act.pin(start, ['one'], 'x', to);
      expect(readDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ ok: true, doc, notes: [] });
      const { left, right } = box(pages.setSize(doc, see(doc), wide, 'pin'), 'one');
      return [left - 20, right - 40];
    };
    expect(x('start')).toEqual([0, 0]);
    expect(x('middle')).toEqual([100, 100]);
    expect(x('end')).toEqual([200, 200]);
    expect(x('both')).toEqual([0, 200]);
    expect(act.pin(act.pin(start, ['one'], 'x', 'end'), ['one'], 'x', undefined)).toEqual(start);
  });

  it('takes objects out of the layout without moving anything, and puts them back', () => {
    const doc = sheet();
    const out = act.outOfLayout(doc, see(doc), ['title', 'art']);
    expect(places(out)).toEqual(places(doc));
    expect(find(out, 'title').auto).toBe(false);
    expect(find(out, 'artist').auto).toBe(true);
    expect(places(act.toLayout(out, ['title', 'art']))).toEqual(places(doc));
  });
});
