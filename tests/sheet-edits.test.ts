import { beforeAll, describe, expect, it } from 'vitest';
import { fromClassic } from '../src/doc/classic.ts';
import { FORMATS } from '../src/doc/formats.ts';
import { LAYOUTS } from '../src/doc/layouts.ts';
import type { Strategy } from '../src/doc/page.ts';
import { readDoc } from '../src/doc/read.ts';
import type { Doc } from '../src/doc/types.ts';
import * as act from '../src/editor/actions.ts';
import { edgesOf } from '../src/editor/geometry.ts';
import * as pages from '../src/editor/page.ts';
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
