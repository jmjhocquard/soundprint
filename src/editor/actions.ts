import { detach } from '../doc/detach.ts';
import type { Pin, Pins, Placement } from '../doc/page.ts';
import { readDoc } from '../doc/read.ts';
import type { Doc, DocObject, Leaf } from '../doc/types.ts';
import type { Evaluated } from '../scene/evaluate.ts';
import { adjust } from './adjust.ts';
import {
  boundsOfAll,
  type Edges,
  frameOf,
  type Handle,
  mirrored,
  moved,
  resized,
  scaled,
  sized,
  turned,
} from './geometry.ts';
import { type Alignment, type Axis, alignBy, distributeBy } from './snap.ts';
import { find, insert, isHeld, leavesIn, namer, outermost, renamed, update, walk } from './tree.ts';

/** What a person does to objects, as steps from one document to the next. */

type Ids = Iterable<string>;

/** Leaves of some objects as they are seen. Ones the layout does not print are left out. */
export const seen = (doc: Doc, { objects }: Evaluated, ids: Ids): Leaf[] =>
  leavesIn(doc, ids)
    .map((leaf) => objects.get(leaf.id) ?? leaf)
    .filter(({ hidden }) => !hidden);

/** The box of a selection: that of the object itself when it is one, turned as it is. */
export function boxOf(doc: Doc, shown: Evaluated, ids: readonly string[]): Placement | null {
  const [only] = ids;
  if (ids.length === 1 && only !== undefined) {
    const leaf = shown.objects.get(only);
    if (leaf) return leaf.hidden ? null : leaf.place;
  }
  const edges = boundsOfAll(seen(doc, shown, ids));
  return edges && frameOf(edges);
}

/** The ones that nobody has locked, which are the only ones that move. */
const free = (doc: Doc, ids: Ids): string[] => [...ids].filter((id) => !isHeld(doc, id));

export const move = (doc: Doc, shown: Evaluated, ids: Ids, dx: number, dy: number): Doc =>
  dx === 0 && dy === 0 ? doc : adjust(doc, shown, ids, (object) => moved(object, dx, dy));

export const turn = (doc: Doc, shown: Evaluated, ids: readonly string[], degrees: number): Doc => {
  const box = boxOf(doc, shown, ids);
  if (!box || degrees === 0) return doc;
  return adjust(doc, shown, ids, (object) => turned(object, box.x, box.y, degrees));
};

export const flip = (doc: Doc, shown: Evaluated, all: Ids, axis: Axis): Doc => {
  const ids = free(doc, all);
  const box = boxOf(doc, shown, ids);
  return box ? adjust(doc, shown, ids, (object) => mirrored(object, axis, box[axis])) : doc;
};

/** Gives one object the box a handle was dragged to, or several the size of theirs. */
export function resize(
  doc: Doc,
  shown: Evaluated,
  ids: readonly string[],
  handle: Handle,
  to: Placement,
): Doc {
  const [only] = ids;
  if (ids.length === 1 && only !== undefined && shown.objects.has(only)) {
    return adjust(doc, shown, ids, (object) => resized(object, to, handle));
  }
  const box = boxOf(doc, shown, ids);
  if (!box) return doc;
  const scale = to.width / box.width;
  // The point that stays: both boxes have it at the same share of their size.
  const [cx, cy] = [still(box.x, to.x, scale), still(box.y, to.y, scale)];
  if (cx === null || cy === null) return doc;
  return adjust(doc, shown, ids, (object) => scaled(object, cx, cy, scale));
}

const still = (from: number, to: number, scale: number): number | null =>
  Math.abs(scale - 1) < 1e-12 ? null : (to - scale * from) / (1 - scale);

export type Measure = 'x' | 'y' | 'width' | 'height' | 'turn';

/** Sets one number of the box, as typed. `x` and `y` are its left and top as it is seen. */
export function measure(
  doc: Doc,
  shown: Evaluated,
  all: Ids,
  what: Measure,
  value: number,
  even: boolean,
): Doc {
  const ids = free(doc, all);
  const box = boxOf(doc, shown, ids);
  if (!box) return doc;
  if (what === 'turn') return turn(doc, shown, ids, value - box.turn);
  if (what === 'x' || what === 'y') {
    const edges = boundsOfAll([{ place: box } as Leaf]) as Edges;
    const by = value - (what === 'x' ? edges.left : edges.top);
    return move(doc, shown, ids, what === 'x' ? by : 0, what === 'y' ? by : 0);
  }
  if (!(value > 0) || !(box[what] > 0)) return doc;
  const scale = value / box[what];
  const single = ids.length === 1 && shown.objects.has(ids[0] as string);
  if (even || !single) {
    // Held at the top left, where a person measures from.
    const handle: Handle = { x: 1, y: 1 };
    return resize(
      doc,
      shown,
      ids,
      handle,
      sized(box, handle, box.width * scale, box.height * scale),
    );
  }
  const handle: Handle = what === 'width' ? { x: 1, y: 0 } : { x: 0, y: 1 };
  return resize(doc, shown, ids, handle, sized(box, handle, value, value));
}

/**
 * Moves every selected object as one thing, groups whole, by steps worked out from their boxes.
 * One that is locked stays where it is, and the others are lined up with it.
 */
function moveEach(
  doc: Doc,
  shown: Evaluated,
  ids: Ids,
  steps: (boxes: readonly Edges[]) => readonly { dx: number; dy: number }[],
): Doc {
  const parts = outermost(doc, ids).flatMap((id) => {
    const box = boundsOfAll(seen(doc, shown, [id]));
    return box ? [{ id, box }] : [];
  });
  const by = steps(parts.map(({ box }) => box));
  return parts.reduce((next, { id }, i) => {
    const { dx, dy } = by[i] as { dx: number; dy: number };
    return Math.hypot(dx, dy) < 1e-9 || isHeld(doc, id) ? next : move(next, shown, [id], dx, dy);
  }, doc);
}

/** Lines objects up with each other, or a single one with the margins or the sheet. */
export function align(
  doc: Doc,
  shown: Evaluated,
  ids: Ids,
  how: Alignment,
  to: 'selection' | 'margins' | 'sheet',
): Doc {
  const { width, height, margin } = doc.page;
  const inset = to === 'margins' ? margin : 0;
  const sheet: Edges = { left: inset, top: inset, right: width - inset, bottom: height - inset };
  const frame = to === 'selection' ? boundsOfAll(seen(doc, shown, ids)) : sheet;
  if (!frame) return doc;
  return moveEach(doc, shown, ids, (boxes) => boxes.map((box) => alignBy(box, frame, how)));
}

export const distribute = (doc: Doc, shown: Evaluated, ids: Ids, axis: Axis): Doc =>
  moveEach(doc, shown, ids, (boxes) =>
    distributeBy(boxes, axis).map((by) => (axis === 'x' ? { dx: by, dy: 0 } : { dx: 0, dy: by })),
  );

/** Whole objects, taken out of the layout and without a part in it, ready to stand on their own. */
export function taken(doc: Doc, shown: Evaluated, ids: Ids): DocObject[] {
  const chosen = outermost(doc, ids);
  const free = detach(doc, new Set(leavesIn(doc, chosen).map(({ id }) => id)), shown);
  const plain = (object: DocObject): DocObject => {
    const { role: _, home: __, ...rest } = object;
    if (rest.kind === 'group') return { ...rest, children: rest.children.map(plain) };
    return rest;
  };
  return chosen.map((id) => plain(find(free, id) as DocObject));
}

const shifted = (object: DocObject, by: number): DocObject =>
  object.kind === 'group'
    ? { ...object, children: object.children.map((child) => shifted(child, by)) }
    : moved(object, by, by);

/** Adds copies in front of the originals, a little further down. */
export function duplicate(doc: Doc, shown: Evaluated, ids: Ids, by?: number) {
  const step = by ?? Math.min(doc.page.width, doc.page.height) * 0.025;
  const name = namer(doc);
  const copies = taken(doc, shown, ids).map((object) => renamed(shifted(object, step), name));
  const above = outermost(doc, ids).at(-1) ?? null;
  return { doc: insert(doc, copies, above), ids: copies.map(({ id }) => id) };
}

const CLIP = 'soundprint/objects';

export const toClipboard = (doc: Doc, shown: Evaluated, ids: Ids): string =>
  JSON.stringify({ type: CLIP, version: doc.version, objects: taken(doc, shown, ids) });

/** Null when a text is not something that was copied here. */
export function fromClipboard(doc: Doc, text: string, by = 0) {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || !('objects' in raw)) return null;
  if (!('type' in raw) || raw.type !== CLIP) return null;
  const version = 'version' in raw ? raw.version : undefined;
  const read = readDoc({ ...doc, version, objects: raw.objects });
  if (!read.ok || read.doc.objects.length === 0) return null;
  const name = namer(doc);
  const added = read.doc.objects.map((object) => renamed(shifted(object, by), name));
  return { doc: insert(doc, added), ids: added.map(({ id }) => id) };
}

/** Gives objects back to the layout. Only those that have a part in it can go. */
export const toLayout = (doc: Doc, ids: Ids): Doc =>
  update(
    doc,
    leavesIn(doc, ids).flatMap(({ id, role, auto }) => (role && !auto ? [id] : [])),
    (object) => {
      const { home: _, ...rest } = object;
      return { ...rest, auto: true };
    },
  );

/** Takes objects out of the layout and leaves them exactly where they are. */
export const outOfLayout = (doc: Doc, shown: Evaluated, ids: Ids): Doc =>
  detach(doc, new Set(leavesIn(doc, ids).map(({ id }) => id)), shown);

/** What objects keep their distance to when the sheet changes. Undefined leaves it to the nearest edge. */
export const pin = (doc: Doc, ids: Ids, axis: 'x' | 'y', to: Pin | undefined): Doc =>
  update(doc, ids, ({ pins, ...object }) => {
    const { [axis]: _, ...rest } = pins ?? {};
    const next: Pins = to ? { ...rest, [axis]: to } : rest;
    return (Object.keys(next).length ? { ...object, pins: next } : object) as DocObject;
  });

export const show = (doc: Doc, ids: Ids, shown: boolean): Doc =>
  update(doc, ids, ({ hidden: _, ...object }) =>
    shown ? (object as DocObject) : ({ ...object, hidden: true } as DocObject),
  );

export const lock = (doc: Doc, ids: Ids, locked: boolean): Doc =>
  update(doc, ids, ({ locked: _, ...object }) =>
    locked ? ({ ...object, locked: true } as DocObject) : (object as DocObject),
  );

export const rename = (doc: Doc, id: string, name: string): Doc =>
  update(doc, [id], ({ name: _, ...object }) =>
    name.trim() ? ({ ...object, name: name.trim() } as DocObject) : (object as DocObject),
  );

/** Everything a person could mean by "all": what is seen directly on the sheet, or in a group. */
export function all(doc: Doc, shown: Evaluated, inside: string | null): string[] {
  const list = [...walk(doc.objects)].filter(({ parent }) => (parent?.id ?? null) === inside);
  return (
    list
      .filter(({ object }) => !object.locked && !object.hidden)
      // What the layout leaves out would be moved or deleted without anybody seeing it.
      .filter(({ object }) => seen(doc, shown, [object.id]).length > 0)
      .map(({ object }) => object.id)
  );
}
