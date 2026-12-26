import { LIMITS } from '../doc/read.ts';
import type { Doc, DocObject, GroupObject, Leaf } from '../doc/types.ts';

/** Finding and rearranging objects. Lists run back to front, as in the document. */

type List = readonly DocObject[];

/** Every object of a tree, groups before what is in them. */
export function* walk(
  objects: List,
  parent: GroupObject | null = null,
): Generator<{ object: DocObject; parent: GroupObject | null }> {
  for (const object of objects) {
    yield { object, parent };
    if (object.kind === 'group') yield* walk(object.children, object);
  }
}

/** Whether a sheet can take this, or whether reading it back would leave something out. */
export function hasRoom({ objects }: Doc, before: Doc): boolean {
  if (objects === before.objects) return true;
  const now = measure(objects);
  if (now.count <= LIMITS.objects && now.depth <= LIMITS.depth) return true;
  // What is too much already can still be made less, step by step.
  const then = measure(before.objects);
  return now.count <= then.count && now.depth <= then.depth;
}

function measure(objects: List): { count: number; depth: number } {
  let [count, depth] = [objects.length, 0];
  for (const object of objects) {
    if (object.kind !== 'group') continue;
    const inside = measure(object.children);
    count += inside.count;
    depth = Math.max(depth, inside.depth + 1);
  }
  return { count, depth };
}

export function find(doc: Doc, id: string): DocObject | undefined {
  for (const { object } of walk(doc.objects)) if (object.id === id) return object;
  return undefined;
}

/** The groups an object is in, outermost first. */
export function groupsAround(doc: Doc, id: string): GroupObject[] {
  const search = (objects: List): GroupObject[] | null => {
    for (const object of objects) {
      if (object.id === id) return [];
      if (object.kind !== 'group') continue;
      const inner = search(object.children);
      if (inner) return [object, ...inner];
    }
    return null;
  };
  return search(doc.objects) ?? [];
}

/** An object is out of reach when it, or a group around it, is locked or hidden. */
export function isHeld(doc: Doc, id: string): boolean {
  const object = find(doc, id);
  return [object, ...groupsAround(doc, id)].some((item) => item?.locked || item?.hidden);
}

/** Whether it is locked, by itself or by a group around it. */
export const isLocked = (doc: Doc, id: string): boolean =>
  [find(doc, id), ...groupsAround(doc, id)].some((item) => item?.locked);

/** The leaves of these objects, each once, however the objects overlap. */
export function leavesIn(doc: Doc, ids: Iterable<string>): Leaf[] {
  const wanted = new Set(ids);
  const collect = (objects: List, all: boolean): Leaf[] =>
    objects.flatMap((object) => {
      const inside = all || wanted.has(object.id);
      if (object.kind === 'group') return collect(object.children, inside);
      return inside ? [object] : [];
    });
  return collect(doc.objects, false);
}

/** Leaves out what is inside another of the objects. In the order of the document. */
export function outermost(doc: Doc, ids: Iterable<string>): string[] {
  const wanted = new Set(ids);
  const collect = (objects: List): string[] =>
    objects.flatMap((object) => {
      if (wanted.has(object.id)) return [object.id];
      return object.kind === 'group' ? collect(object.children) : [];
    });
  return collect(doc.objects);
}

/** Replaces every object by what `change` makes of it: itself, others, or nothing. Empty groups go. */
export function rebuild(doc: Doc, change: (object: DocObject) => DocObject | List | null): Doc {
  const each = (objects: List): List => {
    let same = true;
    const out: DocObject[] = [];
    for (const object of objects) {
      let next: DocObject | List | null = change(object);
      // What was replaced as a whole is not looked into again.
      if (next === object && object.kind === 'group') {
        const children = each(object.children);
        if (children !== object.children) next = children.length ? { ...object, children } : null;
      }
      if (next !== object) same = false;
      if (Array.isArray(next)) out.push(...next);
      else if (next) out.push(next as DocObject);
    }
    return same ? objects : out;
  };
  const objects = each(doc.objects);
  return objects === doc.objects ? doc : { ...doc, objects };
}

export const update = (doc: Doc, ids: Iterable<string>, change: (o: DocObject) => DocObject) => {
  const wanted = new Set(ids);
  const each = (object: DocObject): DocObject => {
    const next = wanted.has(object.id) ? change(object) : object;
    if (next.kind !== 'group') return next;
    const children = next.children.map(each);
    return children.every((child, i) => child === next.children[i]) ? next : { ...next, children };
  };
  const objects = doc.objects.map(each);
  return objects.every((object, i) => object === doc.objects[i]) ? doc : { ...doc, objects };
};

export const remove = (doc: Doc, ids: Iterable<string>): Doc => {
  const wanted = new Set(ids);
  return rebuild(doc, (object) => (wanted.has(object.id) ? null : object));
};

/** Names that are free in a document: `text`, `text-2`, `text-3`. */
export function namer(doc: Doc): (wish: string) => string {
  const taken = new Set([...walk(doc.objects)].map(({ object }) => object.id));
  return (wish) => {
    const stem = wish.replace(/-\d+$/, '') || 'object';
    let id = stem;
    for (let n = 2; taken.has(id); n++) id = `${stem}-${n}`;
    taken.add(id);
    return id;
  };
}

/** The same object, and all that is in it, under names of its own. */
export function renamed(object: DocObject, name: (wish: string) => string): DocObject {
  const id = name(object.id);
  if (object.kind !== 'group') return { ...object, id };
  return { ...object, id, children: object.children.map((child) => renamed(child, name)) };
}

/** Puts objects in front of another one, in the same group, or in front of everything. */
export function insert(doc: Doc, added: List, above: string | null = null): Doc {
  if (above === null || !find(doc, above)) return { ...doc, objects: [...doc.objects, ...added] };
  return rebuild(doc, (object) => (object.id === above ? [object, ...added] : object));
}

export type Step = 'front' | 'forward' | 'backward' | 'back';

/** Moves objects through the order of the group each is in. */
export function reorder(doc: Doc, ids: Iterable<string>, step: Step): Doc {
  const wanted = new Set(outermost(doc, ids));
  const each = (objects: List): List => {
    let list = objects.map((object) => {
      if (object.kind !== 'group' || wanted.has(object.id)) return object;
      const children = each(object.children);
      return children === object.children ? object : { ...object, children };
    });
    const chosen = (object: DocObject | undefined) => Boolean(object && wanted.has(object.id));
    if (step === 'front' || step === 'back') {
      const picked = list.filter(chosen);
      const rest = list.filter((object) => !chosen(object));
      list = step === 'front' ? [...rest, ...picked] : [...picked, ...rest];
    } else {
      // Started from the end they move towards, so that they do not overtake each other.
      const way = step === 'forward' ? 1 : -1;
      const order = [...list.keys()];
      if (way > 0) order.reverse();
      for (const i of order) {
        const [one, two] = [list[i], list[i + way]];
        if (one && two && chosen(one) && !chosen(two)) {
          list[i] = two;
          list[i + way] = one;
        }
      }
    }
    return list.every((object, i) => object === objects[i]) ? objects : list;
  };
  const objects = each(doc.objects);
  return objects === doc.objects ? doc : { ...doc, objects };
}

/**
 * Moves objects to a place in the tree: into a group, or the sheet itself with
 * null, in front of `under` of its present children.
 */
export function moveTo(doc: Doc, ids: Iterable<string>, parent: string | null, under: number): Doc {
  const chosen = outermost(doc, ids);
  const wanted = new Set(chosen);
  // A group cannot go into itself.
  if (
    parent !== null &&
    [parent, ...groupsAround(doc, parent).map(({ id }) => id)].some((id) => wanted.has(id))
  ) {
    return doc;
  }
  const target = parent === null ? null : find(doc, parent);
  if (parent !== null && target?.kind !== 'group') return doc;
  const list = target?.kind === 'group' ? target.children : doc.objects;
  const moved = chosen.map((id) => find(doc, id) as DocObject);
  const keep = (objects: List) => objects.filter(({ id }) => !wanted.has(id));
  const next = [...keep(list.slice(0, under)), ...moved, ...keep(list.slice(under))];
  const put = (objects: List): List =>
    objects.flatMap((object): List => {
      if (object.kind !== 'group' || wanted.has(object.id)) return [object];
      const children = put(object.id === parent ? next : keep(object.children));
      return children.length ? [{ ...object, children }] : [];
    });
  return { ...doc, objects: put(parent === null ? next : keep(doc.objects)) };
}

/** Puts objects into a new group, where the frontmost of them was. */
export function group(
  doc: Doc,
  ids: Iterable<string>,
  masked = false,
): { doc: Doc; id: string | null } {
  const chosen = outermost(doc, ids);
  const front = chosen.at(-1);
  if (front === undefined) return { doc, id: null };
  const members = chosen.map((id) => find(doc, id) as DocObject);
  const id = namer(doc)('group');
  const made: GroupObject = {
    ...{ kind: 'group', id, children: members, opacity: 1, blend: 'normal' },
    place: (members[0] as DocObject).place,
    ...(masked && { masked }),
  };
  const wanted = new Set(chosen);
  return {
    id,
    doc: rebuild(doc, (object) => {
      if (object.id === front) return made;
      return wanted.has(object.id) ? null : object;
    }),
  };
}

/** Takes groups apart. What was in them is where it was, and is returned to be selected. */
export function ungroup(doc: Doc, ids: Iterable<string>): { doc: Doc; freed: string[] } {
  const wanted = new Set(ids);
  const freed: string[] = [];
  const next = rebuild(doc, (object) => {
    if (object.kind !== 'group' || !wanted.has(object.id)) return object;
    freed.push(...object.children.map(({ id }) => id));
    return object.children;
  });
  return { doc: next, freed };
}
