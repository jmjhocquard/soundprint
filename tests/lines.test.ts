import { beforeAll, describe, expect, it } from 'vitest';
import { fromClassic } from '../src/doc/classic.ts';
import { readDoc } from '../src/doc/read.ts';
import type { Curve, Doc, ShapeKind, TextObject } from '../src/doc/types.ts';
import { adjust } from '../src/editor/adjust.ts';
import { LINES, lineOf, putOnShape, setLine } from '../src/editor/lines.ts';
import { newShape } from '../src/editor/make.ts';
import { find, insert } from '../src/editor/tree.ts';
import { setCurve, setStyle } from '../src/editor/type.ts';
import { type Evaluated, evaluate } from '../src/scene/evaluate.ts';
import {
  eachPoint,
  lineLength,
  mapOutline,
  readPath,
  textOutline,
  writePath,
} from '../src/scene/outline.ts';
import type { PathNode } from '../src/scene/types.ts';
import { type TextBlock, type Typefaces, unbrokenWidth } from '../src/text/layout.ts';
import { PRESETS } from '../src/v1/presets.ts';
import { openingSettings } from '../src/v1/settings.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});
const see = (doc: Doc): Evaluated =>
  evaluate(doc, { faces, sound: () => demoMap('ballast'), art: () => [] });
const sheet = (title = 'Ballast'): Doc =>
  fromClassic(openingSettings({ title, artist: 'Someone', note: '' }, PRESETS[1]?.id ?? ''), {
    ...{ id: 'ballast', name: 'ballast.wav' },
  });
const expectKept = (doc: Doc) =>
  expect(readDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ ok: true, doc, notes: [] });
const titleOf = (doc: Doc) => see(doc).objects.get('title') as TextObject;
const nodeOf = (doc: Doc, id = 'title'): PathNode => {
  const all = (nodes: Evaluated['scene']['nodes']): PathNode[] =>
    nodes.flatMap((node) =>
      node.kind === 'branch' ? all(node.children) : node.kind === 'path' ? [node] : [],
    );
  const node = all(see(doc).scene.nodes).find((one) => one.id === id);
  if (!node) throw new Error(`${id} is not drawn`);
  return node;
};
const change = (doc: Doc, edit: (title: TextObject, shown: Evaluated) => TextObject): Doc => {
  const shown = see(doc);
  return adjust(doc, shown, ['title'], (leaf) => edit(leaf as TextObject, shown));
};

describe('lines for a text', () => {
  it('are read, and written again as they were', () => {
    for (const { id, path } of LINES) {
      expect(readPath(path), id).not.toBeNull();
      eachPoint(readPath(path) ?? [], (x, y) => {
        // Handles may reach a little out of the box. The spiral's do.
        for (const at of [x, y]) expect(Math.abs(at - 500), id).toBeLessThan(530);
      });
      expect(readPath(writePath(readPath(path) ?? []))).toEqual(readPath(path));
      expect(lineOf(path)?.id).toBe(id);
    }
  });

  it('count the words of all lines, because on a curve they are one', () => {
    const start = sheet('The long slow train that never quite arrives');
    const block = see(start).blocks.get('title') as TextBlock;
    expect(block.lines.length).toBeGreaterThan(1);
    expect(unbrokenWidth(block) * block.size).toBeGreaterThan(block.width * 1.5);
    const bent = (kind: 'circle' | 'arc') => {
      const doc = change(start, (object, { blocks }) =>
        setCurve(object, kind, blocks.get('title'), start.page),
      );
      return { width: see(doc).blocks.get('title')?.width ?? 0, place: titleOf(doc).place };
    };
    const round = bent('circle');
    expect(round.width).toBeLessThan(round.place.width * Math.PI);
    expect(bent('arc').width).toBeLessThan(start.page.width);
    // A break that somebody typed stays one.
    const typed = see(sheet('Two\nlines typed')).blocks.get('title') as TextBlock;
    expect(unbrokenWidth(typed) * typed.size).toBeCloseTo(typed.width, 6);
  });

  it('hold all the words, on the sheet, and are kept in the file', () => {
    for (const title of ['A', 'Ballast', 'The long slow train that never quite arrives']) {
      const start = sheet(title);
      for (const line of LINES) {
        const doc = change(start, (object, { blocks }) =>
          setLine(object, line, blocks.get('title'), start.page),
        );
        expectKept(doc);
        const object = titleOf(doc);
        const { place, style } = object;
        const where = `${line.id} ${title}`;
        expect(place.x - place.width / 2, where).toBeGreaterThan(-1e-6);
        expect(place.x + place.width / 2, where).toBeLessThan(start.page.width + 1e-6);
        expect(place.y - place.height / 2, where).toBeGreaterThan(-1e-6);
        expect(place.y + place.height / 2, where).toBeLessThan(start.page.height + 1e-6);
        const { width = 0 } = see(doc).blocks.get('title') ?? {};
        const long = lineLength(
          mapOutline(readPath(line.path) ?? [], (x, y) => [
            (x / 1000) * place.width,
            (y / 1000) * place.height,
          ]),
        );
        expect(width, where).toBeLessThanOrEqual(long);
        expect(style.size, where).toBeGreaterThan(0.5);
      }
    }
  });

  it('carry the feet of the letters, on either side and at a distance', () => {
    const { style } = titleOf(sheet());
    const sizing = { mode: 'natural' } as const;
    const path = 'M0 500L1000 500';
    const set = (curve: Partial<Extract<Curve, { kind: 'path' }>>) => {
      const doc = change(sheet(), (title) => ({
        ...{ ...title, sizing, style: { ...style, size: 10, case: 'typed' } },
        curve: { kind: 'path', path, at: 0.5, inside: false, ...curve },
        place: { ...title.place, width: 100, height: 100 },
        text: 'HHH',
      }));
      const [low, high, left, right]: [number[], number[], number[], number[]] = [[], [], [], []];
      const block = see(doc).blocks.get('title');
      if (!block) throw new Error('not set');
      eachPoint(textOutline(block), (x, y) => {
        low.push(y);
        left.push(x);
      });
      high.push(...low);
      right.push(...left);
      return {
        ...{ top: Math.min(...high), foot: Math.max(...low) },
        middle: (Math.min(...left) + Math.max(...right)) / 2,
      };
    };
    expect(set({}).foot).toBeCloseTo(50, 5);
    expect(set({}).middle).toBeCloseTo(50, 0);
    expect(set({ lift: 0.5 }).foot).toBeCloseTo(45, 5);
    expect(set({ at: 0.25 }).middle).toBeCloseTo(25, 0);
    // Past the end the line goes straight on.
    expect(set({ at: 1 }).foot).toBeCloseTo(50, 5);
    expect(set({ at: 1 }).middle).toBeCloseTo(100, 0);
    const under = set({ inside: true });
    expect(under.top).toBeCloseTo(50, 5);
    expect(under.middle).toBeCloseTo(50, 0);
  });

  it('that are damaged leave a straight text, and say so', () => {
    const doc = change(sheet(), (title) => ({
      ...title,
      curve: { kind: 'path', path: 'M0 0<script>', at: 0.5, inside: false },
    }));
    const read = readDoc(JSON.parse(JSON.stringify(doc)));
    if (!read.ok) throw new Error(read.reason);
    expect(find(read.doc, 'title')).not.toHaveProperty('curve');
    expect(read.notes.some(({ path }) => path.endsWith('curve.path'))).toBe(true);
  });
});

describe('a text on a shape', () => {
  const KINDS: readonly ShapeKind[] = ['rect', 'ellipse', 'line', 'polygon', 'star', 'arc'];

  it('runs along the edge of every kind, wherever it is', () => {
    for (const kind of KINDS) {
      const start = sheet();
      const place = {
        ...{ ...titleOf(start).place, x: 120, y: 90, turn: 20 },
        ...{ width: 80, height: kind === 'line' ? 0 : 60 },
      };
      const ready = insert(start, [{ ...newShape(start, kind, place), id: 'edge' }]);
      const put = putOnShape(ready, see(ready), 'title', 'edge');
      expectKept(put);
      expect(find(put, 'edge')).toEqual(find(ready, 'edge'));
      expect(titleOf(put).place, kind).toMatchObject(place);
      expect(titleOf(put).curve?.kind).toBe(kind === 'ellipse' ? 'circle' : 'path');
      expect(nodeOf(put).outline.every(Number.isFinite), kind).toBe(true);
    }
  });

  it('runs along a mirrored shape as it is seen, with upright letters', () => {
    const start = sheet();
    const mirrored = (flipX: boolean, flipY: boolean) => {
      const place = {
        ...{ ...titleOf(start).place, x: 120, y: 90, width: 100, height: 100, turn: 0 },
        ...{ flipX, flipY },
      };
      const line = { shape: 'path', path: 'M0 0L1000 1000' } as const;
      const edge = { ...newShape(start, 'line', place), ...line, id: 'edge' };
      const ready = insert(start, [edge]);
      const put = putOnShape(ready, see(ready), 'title', 'edge');
      const { place: words, curve } = titleOf(put);
      expect([!!words.flipX, !!words.flipY]).toEqual([false, false]);
      const block = see(put).blocks.get('title');
      if (!block || curve?.kind !== 'path') throw new Error('not on the line');
      const [xs, ys]: [number[], number[]] = [[], []];
      eachPoint(textOutline(block), (x, y) => {
        xs.push(x);
        ys.push(y);
      });
      const mean = (all: number[]) => all.reduce((sum, one) => sum + one, 0) / all.length;
      const [mx, my] = [mean(xs), mean(ys)];
      const slope = mean(xs.map((x, i) => (x - mx) * ((ys[i] as number) - my)));
      // Above the line on either diagonal, which is where the tops of upright letters are.
      const above = slope > 0 ? mx - my : 100 - mx - my;
      return { falls: slope > 0, above };
    };
    for (const [x, y] of [
      [false, false],
      [true, false],
      [false, true],
      [true, true],
    ] as const) {
      const { falls, above } = mirrored(x, y);
      expect(falls, `${x} ${y}`).toBe(x === y);
      expect(above, `${x} ${y}`).toBeGreaterThan(0);
    }
  });

  it('starts at the top of a closed shape, however it is turned over', () => {
    for (const kind of ['rect', 'polygon', 'star'] as const) {
      for (const [flipX, flipY] of [
        [false, false],
        [true, false],
        [false, true],
        [true, true],
      ] as const) {
        const start = sheet();
        const place = {
          ...{ ...titleOf(start).place, x: 120, y: 90, width: 100, height: 100, turn: 0 },
          ...{ flipX, flipY },
        };
        const small = change(start, (title) => ({
          ...setStyle(title, { size: 6 }),
          sizing: { mode: 'natural' },
        }));
        const ready = insert(small, [
          {
            ...newShape(start, kind, place),
            ...(kind === 'rect' ? {} : { points: 5 }),
            id: 'edge',
          },
        ]);
        const put = putOnShape(ready, see(ready), 'title', 'edge');
        const block = see(put).blocks.get('title');
        if (!block) throw new Error('not on the shape');
        const ys: number[] = [];
        eachPoint(textOutline(block), (_, y) => ys.push(y));
        // At the upper edge or tip, and not below the shape on its head.
        expect(Math.max(...ys), `${kind} ${flipX} ${flipY}`).toBeLessThan(50);
      }
    }
  });

  it('stays where it was when the other one is no shape', () => {
    const doc = sheet();
    expect(putOnShape(doc, see(doc), 'title', 'title')).toBe(doc);
  });
});

describe('an outline of letters', () => {
  /** Set so tight that the letters lie over each other. */
  const tight = (part: Partial<TextObject>) =>
    change(sheet('OOO'), (title) => ({
      ...{ ...title, sizing: { mode: 'natural' }, stroke: 'ink1', strokeWidth: 1 },
      style: { ...title.style, font: 'gloock', size: 40, tracking: -0.15 },
      ...part,
    }));
  const contours = (doc: Doc) => {
    const { outline } = nodeOf(doc);
    let count = 0;
    for (let i = 0; i < outline.length; ) {
      const command = outline[i++] as number;
      if (command === 0) count++;
      i += ([1, 1, 2, 3, 0][command] as number) * 2;
    }
    return count;
  };

  it('joins letters that touch only when asked to', () => {
    const [apart, one] = [tight({}), tight({ joined: true })];
    expect(contours(apart)).toBe(6);
    // One edge round all three, and the three holes.
    expect(contours(one)).toBeLessThan(6);
    expectKept(one);
  });

  it('is not touched where there is no line to be seen', () => {
    const plain = nodeOf(tight({ stroke: 'none', joined: true })).outline;
    expect(nodeOf(tight({ strokeWidth: 0, joined: true })).outline).toEqual(plain);
    expect(nodeOf(tight({ stroke: 'none' })).outline).toEqual(plain);
  });
});
