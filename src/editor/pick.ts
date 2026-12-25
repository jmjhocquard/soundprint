import type { Doc, DocObject, Leaf } from '../doc/types.ts';
import type { Evaluated } from '../scene/evaluate.ts';
import { covers, type Edges, edgesOf } from './geometry.ts';
import { groupsAround } from './tree.ts';

/** Leaves that can be got hold of on the sheet, front to back. */
function reachable(doc: Doc, { objects }: Evaluated): Leaf[] {
  const collect = (list: readonly DocObject[]): Leaf[] =>
    list.flatMap((object) => {
      if (object.hidden || object.locked) return [];
      if (object.kind === 'group') return collect(object.children);
      const leaf = objects.get(object.id);
      return leaf && !leaf.hidden ? [leaf] : [];
    });
  return collect(doc.objects).reverse();
}

/** Everything under a point, front to back. `reach` is in millimetres. */
export const under = (doc: Doc, shown: Evaluated, x: number, y: number, reach: number): string[] =>
  reachable(doc, shown)
    .filter(({ place }) => covers(place, x, y, reach))
    .map(({ id }) => id);

/**
 * What a click on a leaf selects: the outermost group around it, or, when a
 * person has gone into a group, whatever lies directly in that one.
 */
export function selectable(doc: Doc, leaf: string, inside: string | null): string {
  const way = [...groupsAround(doc, leaf).map(({ id }) => id), leaf];
  const entered = inside === null ? -1 : way.indexOf(inside);
  return way[Math.min(entered + 1, way.length - 1)] as string;
}

/** What a rectangle drawn on the sheet touches, as `selectable` would have it. */
export function touched(doc: Doc, shown: Evaluated, area: Edges, inside: string | null): string[] {
  const hit = reachable(doc, shown).filter(({ place }) => {
    const { left, top, right, bottom } = edgesOf(place);
    return left <= area.right && right >= area.left && top <= area.bottom && bottom >= area.top;
  });
  return [...new Set(hit.map(({ id }) => selectable(doc, id, inside)))].reverse();
}
