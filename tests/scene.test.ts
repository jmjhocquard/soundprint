import { beforeAll, describe, expect, it } from 'vitest';
import { fromClassic } from '../src/doc/classic.ts';
import type { Placement } from '../src/doc/page.ts';
import type { ArtObject, Doc, DocObject, ShapeObject, TextObject } from '../src/doc/types.ts';
import {
  type DrawnArt,
  evaluate,
  hugged,
  type Resources,
  requestOf,
  setText,
} from '../src/scene/evaluate.ts';
import { at, matrixOf } from '../src/scene/matrix.ts';
import { eachPoint, readPath, shapeOutline, textOutline } from '../src/scene/outline.ts';
import type { ArtNode } from '../src/scene/types.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { PRESETS } from '../src/v1/presets.ts';
import { openingSettings } from '../src/v1/settings.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

const PLACE: Placement = {
  ...{ x: 100, y: 80, width: 60, height: 40 },
  ...{ turn: 0, flipX: false, flipY: false },
};
const LOOK = { place: PLACE, opacity: 1, blend: 'normal' } as const;

const rect = (id: string, change: Partial<ShapeObject> = {}): ShapeObject => ({
  ...LOOK,
  ...{ kind: 'shape', id, shape: 'rect', fill: 'ink1', stroke: 'none', strokeWidth: 0 },
  ...change,
});

const words = (change: Partial<TextObject> = {}): TextObject => ({
  ...LOOK,
  ...{ kind: 'text', id: 'words', text: 'Hamburg', sizing: { mode: 'natural' } },
  ...{ fill: 'ink1', stroke: 'none', strokeWidth: 0 },
  style: {
    ...{ font: 'schibsted-grotesk', italic: false, axes: { wght: 900 }, size: 10 },
    ...{ tracking: 0, leading: 1, paragraph: 0, case: 'typed', align: 'start', features: {} },
  },
  ...change,
});

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});

const resources = (change: Partial<Resources> = {}): Resources => ({
  ...{ faces, sound: () => demoMap('ballast'), art: () => [] },
  ...change,
});

const opening = () =>
  fromClassic(openingSettings({ title: 'Ballast', artist: '', note: '' }, PRESETS[0]?.id ?? ''), {
    id: 'ballast',
    name: 'ballast.wav',
  });
const withObjects = (...objects: DocObject[]): Doc => ({ ...opening(), layout: null, objects });
const artOf = (doc: Doc) => doc.objects.find(({ kind }) => kind === 'art') as ArtObject;

describe('evaluate', () => {
  it('says when the layout left a title out because its font is not there', () => {
    const doc = opening();
    const title = doc.objects.find(({ role }) => role === 'title') as TextObject;
    const late: Typefaces = {
      ...faces,
      cuts: (style) => (style.font === title.style.font ? [] : faces.cuts(style)),
    };
    const without = evaluate(doc, resources({ faces: late }));
    // It has no size, so the layout could not place it.
    expect(without.objects.get(title.id)?.hidden).toBe(true);
    const told = without.notices.filter(({ kind }) => kind === 'font');
    expect(told).toEqual([{ id: title.id, kind: 'font', detail: title.style.font }]);
    expect(evaluate(doc, resources()).notices.some(({ kind }) => kind === 'font')).toBe(false);
    // A layout without a title needs no font for it, and a hidden title neither.
    const bare = { ...doc, layout: { title: 1, caption: 0.0165, id: 'bare' } };
    const about = (one: Doc) =>
      evaluate(one, resources({ faces: late })).notices.filter(({ kind }) => kind !== 'empty');
    expect(about(bare)).toEqual([]);
    const hidden = doc.objects.map((one) => (one.id === title.id ? { ...one, hidden: true } : one));
    expect(about({ ...doc, objects: hidden })).toEqual([]);
  });

  it('lists artwork that is not drawn yet, and shows the last one stretched into the frame', () => {
    const doc = opening();
    const none = evaluate(doc, resources({ art: () => undefined }));
    expect(none.missing).toHaveLength(1);
    expect(none.scene.nodes.some(({ kind }) => kind === 'art')).toBe(false);

    const old: DrawnArt = { layers: [], box: { x: 0, y: 0, width: 100, height: 300 } };
    const { scene, objects, missing } = evaluate(
      doc,
      resources({ art: () => undefined, earlier: () => old }),
    );
    expect(missing).toHaveLength(1);
    const node = scene.nodes.find((one) => one.kind === 'art') as ArtNode;
    const place = objects.get('art')?.place as Placement;
    const [x, y] = at(node.matrix, 100, 300);
    expect(x).toBeCloseTo(place.x + place.width / 2);
    expect(y).toBeCloseTo(place.y + place.height / 2);
  });

  it('draws nothing again for a move, a turn, a colour or a scale with its line unit', () => {
    const doc = opening();
    const art: ArtObject = { ...artOf(doc), place: PLACE, offset: undefined, line: 0.21 };
    const request = JSON.stringify(requestOf(art, doc));
    const same = (change: Partial<ArtObject>) =>
      expect(JSON.stringify(requestOf({ ...art, ...change }, doc))).toBe(request);
    same({ place: { ...PLACE, x: 3, y: -900, turn: 33, flipX: true } });
    same({ colours: { kind: 'inks', colours: ['#112233', 'ink2', 'paper'] }, opacity: 0.3 });
    for (const scale of [0.1, 1 / 3, 1.1, 7.77]) {
      const { width, height } = PLACE;
      const place = { ...PLACE, width: width * scale, height: height * scale };
      same({ place, line: art.line * scale });
    }
    const wider = requestOf({ ...art, place: { ...PLACE, width: 61 } }, doc);
    expect(JSON.stringify(wider)).not.toBe(request);
  });

  it('keeps the room of an object that was placed by hand', () => {
    const doc = opening();
    const before = evaluate(doc, resources()).objects;
    const objects = doc.objects.map((object) =>
      object.id === 'title' ? { ...object, auto: false, place: PLACE } : object,
    );
    const after = evaluate({ ...doc, objects }, resources()).objects;
    expect(after.get('art')).toEqual(before.get('art'));
    expect(after.get('title')?.place).not.toEqual(before.get('title')?.place);
  });

  it('lets a text grow away from the edge its lines start at, however it is turned', () => {
    for (const change of [{}, { turn: 30 }, { turn: -90, flipX: true }, { flipY: true }]) {
      const place = { ...PLACE, ...change };
      for (const [align, share] of [
        ['start', 0],
        ['centre', 0.5],
        ['end', 1],
      ] as const) {
        const text = words({ place, style: { ...words().style, align } });
        const { style, sizing } = text;
        const block = setText({ text: 'Hamburg', style, sizing, width: 60, height: 40 }, faces);
        const box = hugged(text, block);
        expect(box.width).toBeCloseTo(block.width);
        expect(box.width).not.toBeCloseTo(place.width);
        const held = at(matrixOf(box), box.width * share, 0);
        const was = at(matrixOf(place), place.width * share, 0);
        expect(held[0]).toBeCloseTo(was[0]);
        expect(held[1]).toBeCloseTo(was[1]);
      }
    }
  });

  it('makes a branch only of groups that are not plain', () => {
    const group = (change: object): DocObject => ({
      ...LOOK,
      ...{ kind: 'group', id: 'group', children: [rect('a'), rect('b')] },
      ...change,
    });
    const nodes = (object: DocObject) => evaluate(withObjects(object), resources()).scene.nodes;
    expect(nodes(group({})).map(({ id }) => id)).toEqual(['a', 'b']);
    expect(nodes(group({ hidden: true }))).toEqual([]);
    expect(nodes(group({ opacity: 0.5 }))).toMatchObject([
      { kind: 'branch', alpha: 0.5, mask: null, children: [{ id: 'a' }, { id: 'b' }] },
    ]);
    expect(nodes(group({ masked: true }))).toMatchObject([
      { kind: 'branch', mask: [{ id: 'a' }], children: [{ id: 'b' }] },
    ]);
  });

  it('puts fill and stroke together before they are seen through', () => {
    const both = rect('a', { stroke: 'ink2', strokeWidth: 2, opacity: 0.5 });
    expect(evaluate(withObjects(both), resources()).scene.nodes).toMatchObject([
      { kind: 'branch', alpha: 0.5, children: [{ kind: 'path', alpha: 1 }] },
    ]);
  });

  it('says when an artwork is drawn and has nothing to show', () => {
    const doc = opening();
    const empties = (change: Partial<Resources>) =>
      evaluate(doc, resources(change)).notices.filter(({ kind }) => kind === 'empty');
    expect(empties({ art: () => [] })).toEqual([{ id: artOf(doc).id, kind: 'empty', detail: '' }]);
    expect(empties({ art: () => undefined })).toEqual([]);
  });

  it('says what is wrong instead of dropping it', () => {
    const { notices, scene } = evaluate(
      withObjects(
        rect('far', { place: { ...PLACE, x: -500 } }),
        rect('odd', { shape: 'path', path: 'M0 0 A 1 2 3' }),
        words({ id: 'signs', text: 'a\u4e2d' }),
        words({ id: 'fontless', style: { ...words().style, font: 'nowhere' } }),
      ),
      resources(),
    );
    expect(notices).toEqual([
      { id: 'far', kind: 'outside', detail: '' },
      { id: 'odd', kind: 'outline', detail: '' },
      { id: 'signs', kind: 'characters', detail: '\u4e2d' },
      { id: 'fontless', kind: 'font', detail: 'nowhere' },
    ]);
    expect(scene.nodes.map(({ id }) => id)).toEqual(['far', 'signs']);
    const silent = evaluate(opening(), resources({ sound: () => null }));
    expect(silent.notices).toContainEqual({ id: 'art', kind: 'sound', detail: 'ballast' });
  });
});

describe('outlines', () => {
  const reach = (outline: readonly number[]) => {
    const [xs, ys]: [number[], number[]] = [[], []];
    eachPoint(outline, (x, y) => {
      xs.push(x);
      ys.push(y);
    });
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };

  it('fill the box of a shape and stay in it', () => {
    for (const shape of ['rect', 'ellipse'] as const) {
      const outline = shapeOutline(rect('a', { shape, corner: 8 }), 60, 40);
      reach(outline).forEach((value, i) => {
        expect(value).toBeCloseTo([0, 0, 60, 40][i] as number);
      });
    }
    // A polygon with four corners stands on its tip.
    const four = shapeOutline(rect('a', { shape: 'polygon', points: 4 }), 60, 40);
    expect(reach(four).map(Math.round)).toEqual([0, 0, 60, 40]);
  });

  it('are read from plain paths and nothing else', () => {
    expect(readPath('M0 0L10,5 20 5Q1 2 3 4Z')).toEqual([
      ...[0, 0, 0, 1, 10, 5, 1, 20, 5],
      ...[2, 1, 2, 3, 4, 4],
    ]);
    for (const bad of ['', 'L1 1', 'M1', 'M0 0 l5 5', 'M0 0Z4', 'M0 0L1e999 2', 'M0 0<script>']) {
      expect(readPath(bad), bad).toBeNull();
    }
  });

  it('of letters follow a circle, outside and inside it', () => {
    const { style } = words();
    const sizing = { mode: 'natural' } as const;
    const box = { width: 100, height: 100 };
    for (const inside of [false, true]) {
      const curve = { kind: 'circle', at: 0, inside } as const;
      const block = setText({ text: 'nnnnnnn', style, sizing, ...box, curve }, faces);
      const far: number[] = [];
      eachPoint(textOutline(block), (x, y) => far.push(Math.hypot(x - 50, y - 50)));
      // The feet of the letters stand on the ring. Straight feet dip into it by a hair.
      if (inside) expect(Math.max(...far)).toBeLessThan(50.6);
      else expect(Math.min(...far)).toBeGreaterThan(49.4);
      expect(inside ? Math.min(...far) : Math.max(...far)).toBeCloseTo(inside ? 44.8 : 55.2, 0);
    }
  });

  it('of letters bend evenly to both sides, and not at all at nought', () => {
    const { style } = words();
    const sizing = { mode: 'natural' } as const;
    const bent = (bend: number) => {
      const curve = { kind: 'arc', bend } as const;
      const block = setText({ text: 'HHHHH', style, sizing, width: 100, height: 40, curve }, faces);
      return reach(textOutline(block)) as [number, number, number, number];
    };
    for (const bend of [-100, -40, 0, 40, 100]) {
      const [left, , right] = bent(bend);
      expect((left + right) / 2, `${bend}`).toBeCloseTo(50, 0);
    }
    const height = (bend: number) => bent(bend)[3] - bent(bend)[1];
    expect(height(0)).toBeCloseTo(7, 0);
    expect(height(60)).toBeGreaterThan(height(20));
  });
});
