import type { Doc, DocObject } from '../doc/types.ts';

/** One line of the list of layers. */
export interface Row {
  object: DocObject;
  depth: number;
  parent: string | null;
  /** Its place among the children of its parent, back to front. */
  index: number;
  /** Hidden or locked by a group around it. */
  hidden: boolean;
  locked: boolean;
}

/** The layers as they are listed: the front one first, and closed groups without what is in them. */
export function rowsOf(doc: Doc, closed: ReadonlySet<string>): Row[] {
  const rows: Row[] = [];
  const add = (
    list: readonly DocObject[],
    parent: string | null,
    depth: number,
    hidden: boolean,
    locked: boolean,
  ) => {
    for (let index = list.length - 1; index >= 0; index--) {
      const object = list[index] as DocObject;
      rows.push({ object, depth, parent, index, hidden, locked });
      if (object.kind !== 'group' || closed.has(object.id)) continue;
      const [hides, locks] = [hidden || !!object.hidden, locked || !!object.locked];
      add(object.children, object.id, depth + 1, hides, locks);
    }
  };
  add(doc.objects, null, 0, false, false);
  return rows;
}

/** Where dragged layers would go, as `moveTo` takes it. */
export interface Drop {
  parent: string | null;
  under: number;
  /** The row it is shown at, and on which side of it. */
  at: number;
  side: 'above' | 'below' | 'into';
}

/**
 * The place for layers held over a row. `share` is how far down the row the
 * pointer is, 0 to 1. The middle of a group means into it.
 */
export function dropAt(
  rows: readonly Row[],
  at: number,
  share: number,
  closed: ReadonlySet<string>,
): Drop {
  const { object, parent, index } = rows[at] as Row;
  if (object.kind === 'group') {
    const front = { parent: object.id, under: object.children.length, at };
    if (share > 0.25 && share < 0.75) return { ...front, side: 'into' };
    // Right under the heading of an open group is the front of what is in it.
    if (share >= 0.75 && !closed.has(object.id)) return { ...front, side: 'into' };
  }
  return share < 0.5
    ? { parent, under: index + 1, at, side: 'above' }
    : { parent, under: index, at, side: 'below' };
}
