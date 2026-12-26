import { beforeAll, describe, expect, it } from 'vitest';
import { fromClassic } from '../src/doc/classic.ts';
import type { Placement, Strategy } from '../src/doc/page.ts';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject, Doc, DocObject, ShapeObject, TextObject } from '../src/doc/types.ts';
import * as act from '../src/editor/actions.ts';
import { adjust } from '../src/editor/adjust.ts';
import { Editor } from '../src/editor/editor.ts';
import {
  covers,
  edgesOf,
  HANDLES,
  type Handle,
  handlesOf,
  inFrame,
  mirrored,
  pulled,
  turned,
} from '../src/editor/geometry.ts';
import { placeFor } from '../src/editor/make.ts';
import { nameOf } from '../src/editor/names.ts';
import { selectable, touched, under } from '../src/editor/pick.ts';
import { dropAt, rowsOf } from '../src/editor/rows.ts';
import { resizePage } from '../src/editor/sheet.ts';
import { linesOf, snapBox } from '../src/editor/snap.ts';
import * as tree from '../src/editor/tree.ts';
import { type Evaluated, evaluate, leavesOf, type Resources } from '../src/scene/evaluate.ts';
import { at, matrixOf } from '../src/scene/matrix.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { PRESETS } from '../src/v1/presets.ts';
import { openingSettings } from '../src/v1/settings.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});
const resources = (): Resources => ({ faces, sound: () => demoMap('ballast'), art: () => [] });

const sheet = (index = 0): Doc =>
  fromClassic(
    openingSettings(
      { title: 'Ballast', artist: 'Someone', note: 'Side A' },
      PRESETS[index]?.id ?? '',
    ),
    { id: 'ballast', name: 'ballast.wav' },
  );
const see = (doc: Doc): Evaluated => evaluate(doc, resources());
const get = <T extends DocObject>(doc: Doc, id: string) => tree.find(doc, id) as T;
const order = (doc: Doc) => [...tree.walk(doc.objects)].map(({ object }) => object.id).join(' ');

const box = (id: string, x: number, y: number, width = 20, height = 10): ShapeObject => ({
  ...{ kind: 'shape', id, shape: 'rect', opacity: 1, blend: 'normal' },
  place: { x, y, width, height, turn: 0, flipX: false, flipY: false },
  ...{ fill: 'ink1', stroke: 'none', strokeWidth: 0 },
});
const plain = (...objects: DocObject[]): Doc => ({ ...sheet(), layout: null, objects });

describe('an edit to what is seen', () => {
  it('takes only the moved object out of the layout, where it was, and one undo puts it back', () => {
    const doc = sheet();
    const editor = new Editor(doc, resources());
    const before = editor.shown.objects;
    const drag = editor.gesture('Move');
    for (const by of [1, 5, 12]) {
      drag.to((base, shown) => act.move(base, shown, ['title'], by, by * 2));
    }
    drag.end();
    const title = get<TextObject>(editor.doc, 'title');
    const was = before.get('title') as TextObject;
    expect(title.auto).toBe(false);
    expect(title.place.x).toBeCloseTo(was.place.x + 12, 9);
    expect(title.place.y).toBeCloseTo(was.place.y + 24, 9);
    expect(title.style.size).toBe(was.style.size);
    // Nothing else moves, and it is the same artwork.
    for (const [id, object] of editor.shown.objects) {
      if (id !== 'title') expect(object).toStrictEqual(before.get(id));
    }
    expect(editor.view.steps.undo).toBe('Move');
    editor.undo();
    expect(editor.doc).toBe(doc);
    expect(editor.view.steps).toStrictEqual({ undo: null, redo: 'Move' });
    editor.redo();
    expect(get(editor.doc, 'title')).toStrictEqual(title);
  });

  it('leaves an object in the layout when the layout does not decide what changed', () => {
    const doc = sheet();
    const red = act.taken(doc, see(doc), ['title']);
    expect(red).toHaveLength(1);
    const editor = new Editor(doc, resources());
    editor.edit('Colour', (base, shown) =>
      adjustText(base, shown, 'title', (t) => ({ ...t, fill: '#ff0000' })),
    );
    editor.edit('Tracking', (base, shown) =>
      adjustText(base, shown, 'title', (t) => ({ ...t, style: { ...t.style, tracking: 0.1 } })),
    );
    expect(get<TextObject>(editor.doc, 'title')).toMatchObject({ auto: true, fill: '#ff0000' });
    // Its stored size is not touched by what the layout made of it.
    expect(get<TextObject>(editor.doc, 'title').style).toStrictEqual({
      ...get<TextObject>(doc, 'title').style,
      tracking: 0.1,
    });
    editor.edit('Size', (base, shown) =>
      adjustText(base, shown, 'artist', (t) => ({ ...t, style: { ...t.style, size: 9 } })),
    );
    expect(get<TextObject>(editor.doc, 'artist').auto).toBe(false);
  });

  it('writes nothing when a gesture is called off or comes back', () => {
    const doc = sheet();
    const editor = new Editor(doc, resources());
    const drag = editor.gesture('Move');
    drag.to((base, shown) => act.move(base, shown, ['title'], 5, 5));
    drag.cancel();
    expect(editor.doc).toBe(doc);
    drag.to((base, shown) => act.move(base, shown, ['title'], 5, 5));
    expect(editor.doc).toBe(doc);
    const back = editor.gesture('Move');
    back.to((base, shown) => act.move(base, shown, ['title'], 5, 5));
    back.to((base) => base);
    back.end();
    expect(editor.view.steps.undo).toBeNull();
    // An undo in the middle of a drag ends it.
    const third = editor.gesture('Move');
    third.to((base, shown) => act.move(base, shown, ['title'], 5, 5));
    editor.undo();
    editor.edit('Nudge', (base, shown) => act.move(base, shown, ['artist'], 1, 0));
    const { doc: nudged } = editor;
    third.to((base, shown) => act.move(base, shown, ['title'], 9, 9));
    third.end();
    expect(editor.doc).toBe(nudged);
  });
});

function adjustText(
  doc: Doc,
  shown: Evaluated,
  id: string,
  change: (t: TextObject) => TextObject,
): Doc {
  return adjust(doc, shown, [id], (object) => change(object as TextObject));
}

describe('resizing', () => {
  const pull = (doc: Doc, id: string, handle: Handle, dx: number, dy: number, even = true) => {
    const shown = see(doc);
    const { place } = shown.objects.get(id) as DocObject;
    return act.resize(
      doc,
      shown,
      [id],
      handle,
      pulled(place, handle, dx, dy, { even, centred: false }),
    );
  };
  const corner: Handle = { x: 1, y: 1 };

  it('scales an artwork without drawing it again, and draws again for another frame', () => {
    const doc = sheet();
    const key = (d: Doc) => see(d).art.get('art')?.key;
    const free = act.move(doc, see(doc), ['art'], 3, 0);
    expect(key(pull(free, 'art', corner, 40, 9))).toBe(key(free));
    expect(key(pull(free, 'art', { x: 1, y: 0 }, 40, 0))).not.toBe(key(free));
    expect(get<ArtObject>(pull(free, 'art', { x: 1, y: 0 }, 40, 0), 'art').line).toBe(
      get<ArtObject>(free, 'art').line,
    );
  });

  it('scales the type of a text by its corner and gives it lines by its side', () => {
    const base = sheet();
    const start = act.move(base, see(base), ['artist'], 0, 20);
    const text = see(start).objects.get('artist') as TextObject;
    const larger = pull(start, 'artist', corner, text.place.width, text.place.height);
    const after = see(larger).objects.get('artist') as TextObject;
    expect(after.style.size).toBeCloseTo(text.style.size * 2, 9);
    expect(after.place.width).toBeCloseTo(text.place.width * 2, 6);
    expect(edgesOf(after.place).left).toBeCloseTo(edgesOf(text.place).left, 6);
    expect(edgesOf(after.place).top).toBeCloseTo(edgesOf(text.place).top, 6);
    const narrow = pull(start, 'artist', { x: 1, y: 0 }, -text.place.width * 0.6, 0);
    expect(get<TextObject>(narrow, 'artist').sizing).toStrictEqual({ mode: 'width' });
    expect(handlesOf(text).every(({ x }) => x !== 0)).toBe(true);
  });

  it('holds the opposite side still, however the object is turned or mirrored', () => {
    for (const turn of [0, 37, 90, 200]) {
      for (const flipX of [false, true]) {
        const place: Placement = { x: 80, y: 60, width: 50, height: 20, turn, flipX, flipY: false };
        for (const handle of HANDLES) {
          const { dx, dy } = inFrame(place, 7, -4);
          const next = pulled(place, handle, dx, dy, { even: false, centred: false });
          const held = (p: Placement) =>
            at(matrixOf(p), ((1 - handle.x) / 2) * p.width, ((1 - handle.y) / 2) * p.height);
          expect(held(next)[0]).toBeCloseTo(held(place)[0], 9);
          expect(held(next)[1]).toBeCloseTo(held(place)[1], 9);
          // And the corner that is dragged follows the pointer.
          if (handle.x === 0 || handle.y === 0) continue;
          const led = (p: Placement) =>
            at(matrixOf(p), ((1 + handle.x) / 2) * p.width, ((1 + handle.y) / 2) * p.height);
          expect(led(next)[0]).toBeCloseTo(led(place)[0] + 7, 9);
          expect(led(next)[1]).toBeCloseTo(led(place)[1] - 4, 9);
        }
      }
    }
  });

  it('scales several objects as one, type and all', () => {
    const doc = plain(box('a', 20, 20), box('b', 60, 50));
    const frame = act.boxOf(doc, see(doc), ['a', 'b']) as Placement;
    const to = pulled(frame, corner, frame.width, 0, { even: true, centred: false });
    const next = act.resize(doc, see(doc), ['a', 'b'], corner, to);
    const scale = to.width / frame.width;
    expect(get(next, 'a').place).toMatchObject({ width: 20 * scale, height: 10 * scale });
    const after = act.boxOf(next, see(next), ['a', 'b']) as Placement;
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(after[key]).toBeCloseTo(to[key], 9);
    }
  });

  it('takes typed numbers', () => {
    const doc = plain(box('a', 20, 20));
    const set = (what: act.Measure, value: number, even = false) =>
      get(act.measure(doc, see(doc), ['a'], what, value, even), 'a').place;
    expect(set('x', 0)).toMatchObject({ x: 10, y: 20 });
    expect(set('width', 40)).toMatchObject({ x: 30, y: 20, width: 40, height: 10 });
    const even = set('height', 20, true);
    expect(even.width).toBeCloseTo(40, 9);
    expect(even.x).toBeCloseTo(30, 9);
    expect(even.y).toBeCloseTo(25, 9);
    expect(set('turn', 90).turn).toBe(90);
    expect(set('width', 0)).toStrictEqual(get(doc, 'a').place);
  });
});

describe('turning and mirroring', () => {
  it('come back exactly where they can', () => {
    let object: ShapeObject = box('a', 13, 27);
    for (let i = 0; i < 4; i++) object = turned(object, 50, 50, 90);
    expect(object.place.turn).toBe(0);
    expect(object.place.x).toBeCloseTo(13, 9);
    const twice = mirrored(mirrored(turned(box('b', 5, 6), 0, 0, 30), 'x', 9), 'x', 9);
    expect(twice.place).toMatchObject({ turn: 30, flipX: false });
    expect(twice.place.x).toBeCloseTo(turned(box('b', 5, 6), 0, 0, 30).place.x, 9);
  });

  it('mirrors a turned object as a mirror on the page would', () => {
    const object = turned(box('a', 30, 40), 30, 40, 25);
    const after = mirrored(object, 'x', 50);
    const [x, y] = at(matrixOf(object.place), 3, 4);
    const [mx, my] = at(matrixOf(after.place), 3, 4);
    expect(mx).toBeCloseTo(100 - x, 9);
    expect(my).toBeCloseTo(y, 9);
  });
});

describe('the tree', () => {
  const doc = plain(box('a', 0, 0), box('b', 10, 0), box('c', 20, 0), box('d', 30, 0));

  it('groups where the frontmost was, and takes groups apart again', () => {
    const { doc: grouped, id } = tree.group(doc, ['c', 'a']);
    expect(order(grouped)).toBe('b group a c d');
    expect(tree.groupsAround(grouped, 'a').map((g) => g.id)).toStrictEqual([id]);
    const { doc: apart, freed } = tree.ungroup(grouped, [id as string]);
    expect(order(apart)).toBe('b a c d');
    expect(freed).toStrictEqual(['a', 'c']);
    expect(order(tree.remove(grouped, ['a', 'c']))).toBe('b d');
    expect(readDoc(grouped)).toStrictEqual({ ok: true, doc: grouped, notes: [] });
  });

  it('changes the order one step or all the way, and never lets a selection overtake itself', () => {
    const go = (ids: string[], step: tree.Step) => order(tree.reorder(doc, ids, step));
    expect(go(['a', 'b'], 'forward')).toBe('c a b d');
    expect(go(['a', 'c'], 'forward')).toBe('b a d c');
    expect(go(['c', 'd'], 'forward')).toBe('a b c d');
    expect(go(['b', 'c'], 'backward')).toBe('b c a d');
    expect(go(['b', 'a'], 'front')).toBe('c d a b');
    expect(go(['d'], 'back')).toBe('d a b c');
    expect(tree.reorder(doc, ['d'], 'front')).toBe(doc);
  });

  it('moves objects into groups and out, and no group into itself', () => {
    const { doc: grouped } = tree.group(doc, ['a', 'b']);
    expect(order(grouped)).toBe('group a b c d');
    expect(order(tree.moveTo(grouped, ['d'], 'group', 1))).toBe('group a d b c');
    expect(order(tree.moveTo(grouped, ['a'], null, 2))).toBe('group b c a d');
    expect(order(tree.moveTo(grouped, ['a', 'b'], null, 0))).toBe('a b c d');
    expect(order(tree.moveTo(grouped, ['a', 'b'], 'group', 0))).toBe('group a b c d');
    expect(tree.moveTo(grouped, ['group'], 'group', 0)).toBe(grouped);
    expect(order(tree.moveTo(doc, ['a'], null, 4))).toBe('b c d a');
  });

  it('copies under new names, without a part in the layout', () => {
    const base = sheet();
    const { doc: next, ids } = act.duplicate(base, see(base), ['title']);
    expect(ids).toStrictEqual(['title-2']);
    expect(get(next, 'title-2')).toMatchObject({ auto: false });
    expect(get(next, 'title-2').role).toBeUndefined();
    expect(get(next, 'title')).toBe(get(base, 'title'));
    expect(order(next)).toContain('title title-2');
    const text = act.toClipboard(base, see(base), ['title', 'art']);
    const pasted = act.fromClipboard(base, text);
    expect(pasted?.ids).toStrictEqual(['art-2', 'title-2']);
    for (const other of ['', 'words', '{}', '[1]', 'null', '{"objects":[]}']) {
      expect(act.fromClipboard(base, other)).toBeNull();
    }
  });

  it('puts an object back into the layout', () => {
    const base = sheet();
    const away = act.move(base, see(base), ['title'], 30, 0);
    const back = act.toLayout(away, ['title']);
    expect(see(back).objects.get('title')?.place).toStrictEqual(
      see(base).objects.get('title')?.place,
    );
  });
});

describe('picking', () => {
  const { doc } = tree.group(plain(box('a', 20, 20), box('b', 25, 20), box('c', 80, 80)), [
    'a',
    'b',
  ]);
  it('finds what is under a point, front to back, and leaves out what is held', () => {
    expect(under(doc, see(doc), 20, 20, 0)).toStrictEqual(['b', 'a']);
    expect(under(doc, see(doc), 80, 86, 0)).toStrictEqual([]);
    expect(under(doc, see(doc), 80, 86, 2)).toStrictEqual(['c']);
    const held = act.lock(doc, ['b'], true);
    expect(under(held, see(held), 20, 20, 0)).toStrictEqual(['a']);
    expect(under(act.show(doc, ['group'], false), see(doc), 20, 20, 0)).toStrictEqual([]);
  });

  it('selects the group first and its parts from inside', () => {
    expect(selectable(doc, 'a', null)).toBe('group');
    expect(selectable(doc, 'a', 'group')).toBe('a');
    expect(selectable(doc, 'c', 'group')).toBe('c');
    const area = { left: 0, top: 0, right: 100, bottom: 100 };
    expect(touched(doc, see(doc), area, null)).toStrictEqual(['group', 'c']);
    const editor = new Editor(doc, resources());
    editor.select(['a'], 'group');
    expect(editor.view).toMatchObject({ selection: ['a'], inside: 'group' });
    editor.select(['c']);
    expect(editor.view).toMatchObject({ selection: ['c'], inside: null });
  });

  it('gets hold of a line without a height', () => {
    const line: Placement = { ...box('l', 50, 50, 40, 0).place, turn: 45 };
    expect(covers(line, 60, 60, 1)).toBe(true);
    expect(covers(line, 60, 40, 1)).toBe(false);
  });
});

describe('lining up', () => {
  const edges = (left: number, top: number, width = 20, height = 10) => ({
    ...{ left, top, right: left + width, bottom: top + height },
  });

  it('snaps to the sheet, its margins, guides and other objects, whichever is nearest', () => {
    const base = plain(box('a', 100, 100), box('b', 40, 40));
    const doc: Doc = {
      ...base,
      page: { ...base.page, width: 200, height: 300, margin: 12 },
      guides: { across: [64], down: [] },
    };
    const lines = linesOf(doc, see(doc), new Set(['b']));
    expect(snapBox(edges(1.5, 50, 37), lines, 2)).toMatchObject({ dx: -1.5 });
    expect(snapBox(edges(11, 50), lines, 2)).toMatchObject({ dx: 1 });
    expect(snapBox(edges(44.8, 50), lines, 2).dx).toBeCloseTo(-0.8, 9);
    // The left edge of `a`.
    const beside = snapBox(edges(91, 50), lines, 2);
    expect(beside.dx).toBeCloseTo(-1, 9);
    expect(beside.lines).toContainEqual({ axis: 'x', at: 100, from: 0, to: 300 });
    expect(beside.lines).toContainEqual({ axis: 'x', at: 90, from: 95, to: 105 });
    expect(snapBox(edges(31, 57), lines, 0.5)).toMatchObject({ dx: 0, dy: 0, lines: [] });
  });

  it('keeps distances equal between neighbours, and goes on with a rhythm', () => {
    const doc = plain(box('a', 30, 20), box('b', 130, 20));
    const lines = { ...linesOf(doc, see(doc), new Set()), x: [], y: [] };
    const between = snapBox(edges(69, 16), lines, 2);
    expect(between.dx).toBeCloseTo(1, 9);
    expect(between.gaps).toHaveLength(2);
    const next = snapBox(edges(221, 16), lines, 2);
    expect(next.dx).toBeCloseTo(-1, 9);
  });

  it('aligns and distributes, groups as one', () => {
    const doc = plain(box('a', 20, 20), box('b', 50, 60), box('c', 110, 90, 40));
    const left = act.align(doc, see(doc), ['a', 'b', 'c'], 'left', 'selection');
    expect(['a', 'b', 'c'].map((id) => edgesOf(get(left, id).place).left)).toStrictEqual([
      10, 10, 10,
    ]);
    const even = act.distribute(doc, see(doc), ['c', 'a', 'b'], 'x');
    const [a, b, c] = ['a', 'b', 'c'].map((id) => edgesOf(get(even, id).place));
    expect(a?.left).toBe(10);
    expect(c?.right).toBe(130);
    expect((b?.left ?? 0) - (a?.right ?? 0)).toBeCloseTo((c?.left ?? 0) - (b?.right ?? 0), 9);
    const { doc: grouped, id } = tree.group(doc, ['a', 'b']);
    const right = act.align(grouped, see(grouped), [id as string], 'right', 'sheet');
    expect(edgesOf(get(right, 'b').place).right).toBeCloseTo(doc.page.width, 9);
    expect(get(right, 'b').place.x - get(right, 'a').place.x).toBeCloseTo(30, 9);
  });
});

describe('locked objects', () => {
  const locked = (doc: Doc, id: string) => act.lock(doc, [id], true);
  const place = (doc: Doc, id: string) => get(doc, id).place;

  it('stay where they are while the others line up with them', () => {
    const doc = locked(plain(box('a', 20, 20), box('b', 50, 60), box('c', 110, 90, 40)), 'a');
    const all = ['a', 'b', 'c'];
    const right = act.align(doc, see(doc), all, 'right', 'selection');
    expect(place(right, 'a')).toEqual(place(doc, 'a'));
    expect(edgesOf(place(right, 'b')).right).toBeCloseTo(130, 9);
    const across = act.distribute(locked(doc, 'b'), see(locked(doc, 'b')), all, 'x');
    expect(place(across, 'b')).toEqual(place(doc, 'b'));
    const flipped = act.flip(doc, see(doc), ['a', 'c'], 'x');
    expect(place(flipped, 'a')).toEqual(place(doc, 'a'));
    expect(place(flipped, 'c').flipX).toBe(true);
    const typed = act.measure(doc, see(doc), ['a', 'b'], 'x', 0, true);
    expect(place(typed, 'a')).toEqual(place(doc, 'a'));
    expect(edgesOf(place(typed, 'b')).left).toBeCloseTo(0, 9);
  });

  it('are left alone when they are in a locked group', () => {
    const { doc: grouped, id } = tree.group(plain(box('a', 20, 20), box('b', 50, 60)), ['a', 'b']);
    const doc = locked(grouped, id as string);
    expect(act.align(doc, see(doc), ['a'], 'right', 'sheet')).toEqual(doc);
    expect(act.flip(doc, see(doc), [id as string], 'y')).toEqual(doc);
  });
});

const { place: NOWHERE } = box('nowhere', 0, 0);
/** Where the layout puts an object is not stored, so whatever is written there means nothing. */
const settled = (doc: Doc): Doc => ({
  ...doc,
  objects: doc.objects.map((object) => (object.auto ? { ...object, place: NOWHERE } : object)),
});

describe('another page', () => {
  const sizes = [
    { width: 420, height: 297, format: 'a3' },
    { width: 304.8, height: 304.8, format: 'sleeve' },
    { width: 100, height: 700, format: 'custom' },
  ];

  it('and back gives the same document, whatever the strategy and the way', () => {
    for (const [index] of PRESETS.entries()) {
      if (index % 3) continue;
      const base = sheet(index);
      const start = act.move(base, see(base), ['artist'], 7, -3);
      const home = { ...start.page };
      for (const strategy of ['scale', 'pin', 'reflow'] as const) {
        let doc = start;
        for (const size of [...sizes, home]) {
          doc = resizePage(doc, see(doc), size, strategy);
          expect(readDoc(JSON.parse(JSON.stringify(doc)))).toStrictEqual({
            ok: true,
            doc,
            notes: [],
          });
        }
        const { home: _, ...guides } = doc.guides;
        expect(settled({ ...doc, guides })).toStrictEqual(settled(start));
      }
    }
  });

  it('keeps what a person changed on the way', () => {
    const base = sheet();
    const away = (doc: Doc, strategy: Strategy) =>
      resizePage(doc, see(doc), sizes[0] as (typeof sizes)[0], strategy);
    const wide = away(base, 'pin');
    const edited = adjustText(wide, see(wide), 'title', (t) => ({ ...t, fill: '#123456' }));
    const back = resizePage(edited, see(edited), base.page, 'pin');
    expect(get<TextObject>(settled(back), 'title')).toStrictEqual({
      ...get<TextObject>(settled(base), 'title'),
      fill: '#123456',
    });
  });

  it('makes a poster into a postcard that looks the same', () => {
    const base = sheet();
    const start = act.move(base, see(base), ['title', 'artist'], 7, -3);
    const small = { width: base.page.width / 4, height: base.page.height / 4, format: 'custom' };
    const next = resizePage(start, see(start), small, 'reflow');
    const [large, little] = [see(start), see(next)];
    for (const id of ['title', 'artist', 'art']) {
      const [one, two] = [large.objects.get(id)?.place, little.objects.get(id)?.place];
      expect((two?.x ?? 0) * 4).toBeCloseTo(one?.x ?? 0, 6);
      expect((two?.width ?? 0) * 4).toBeCloseTo(one?.width ?? 0, 6);
    }
  });
});

describe('the list of layers', () => {
  const nested = (): Doc => {
    const base = plain(box('a', 20, 20), box('b', 40, 40), box('c', 60, 60), box('d', 80, 80));
    const { doc, id } = tree.group(base, ['b', 'c']);
    return tree.update(doc, [id as string], (object) => ({ ...object, id: 'g', locked: true }));
  };
  const none = new Set<string>();

  it('has the front one first, and what is in a group under it', () => {
    const rows = rowsOf(nested(), none);
    expect(rows.map(({ object, depth }) => `${depth}${object.id}`).join(' ')).toBe(
      '0d 0g 1c 1b 0a',
    );
    expect(rows[2]).toMatchObject({ parent: 'g', index: 1, locked: true, hidden: false });
    expect(rowsOf(nested(), new Set(['g'])).map(({ object }) => object.id)).toStrictEqual([
      ...['d', 'g', 'a'],
    ]);
  });

  it('puts dragged layers where the line is shown', () => {
    const doc = nested();
    const rows = rowsOf(doc, none);
    const dropped = (id: string, at: number, share: number, closed = none) => {
      const { parent, under } = dropAt(
        closed === none ? rows : rowsOf(doc, closed),
        at,
        share,
        closed,
      );
      return order(tree.moveTo(doc, [id], parent, under));
    };
    expect(dropped('a', 0, 0.2)).toBe('g b c d a');
    expect(dropped('a', 0, 0.8)).toBe('g b c a d');
    expect(dropped('a', 1, 0.1)).toBe('g b c a d');
    expect(dropped('a', 1, 0.5)).toBe('g b c a d');
    expect(tree.groupsAround(tree.moveTo(doc, ['a'], 'g', 2), 'a').map(({ id }) => id)).toEqual([
      'g',
    ]);
    expect(dropped('a', 1, 0.9, new Set(['g']))).toBe('a g b c d');
    expect(dropped('d', 3, 0.3)).toBe('a g b d c');
    // Onto itself nothing moves.
    expect(dropped('c', 2, 0.3)).toBe(order(doc));
  });

  it('calls things what they are, until someone names them', () => {
    const doc = sheet();
    const shown = see(doc);
    const names = new Map(leavesOf(doc.objects).map((o) => [o.id, nameOf(doc, shown, o)]));
    expect(names.get('title')).toBe('Ballast');
    expect(names.get('artwork') ?? names.get('art')).toMatch(/^Strata/);
    const plainDoc = nested();
    const say = (id: string) => nameOf(plainDoc, see(plainDoc), get(plainDoc, id));
    expect([say('a'), say('g')]).toStrictEqual(['Rectangle', 'Group']);
    const named = act.rename(plainDoc, 'a', ' Panel ');
    expect(nameOf(named, see(named), get(named, 'a'))).toBe('Panel');
  });
});

describe('something new', () => {
  it('goes where it was drawn, whichever way', () => {
    const doc = plain();
    expect(placeFor(doc, 'rect', { x: 50, y: 60 }, { x: 10, y: 20 })).toMatchObject({
      ...{ x: 30, y: 40, width: 40, height: 40, turn: 0 },
    });
    const line = placeFor(doc, 'line', { x: 50, y: 50 }, { x: 20, y: 10 });
    const matrix = matrixOf(line);
    const [start, end] = [at(matrix, 0, 0.5), at(matrix, line.width, 0.5)];
    expect(start[0]).toBeCloseTo(50, 3);
    expect(start[1]).toBeCloseTo(50, 3);
    expect(end[0]).toBeCloseTo(20, 3);
    expect(end[1]).toBeCloseTo(10, 3);
    const put = placeFor(doc, 'star', { x: 30, y: 30 }, { x: 30, y: 30 });
    expect(put).toMatchObject({ x: 30, y: 30 });
    expect(put.width).toBeGreaterThan(5);
  });
});
