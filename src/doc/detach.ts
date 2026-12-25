import type { Evaluated } from '../scene/evaluate.ts';
import { requestOf } from '../scene/evaluate.ts';
import type { Doc, DocObject } from './types.ts';

/**
 * Takes objects out of the automatic layout, exactly where it had put them.
 * Everything the layout decided is written into them, so nothing moves.
 */
export function detach(
  doc: Doc,
  ids: ReadonlySet<string>,
  { objects }: Pick<Evaluated, 'objects'>,
): Doc {
  const free = (object: DocObject): DocObject => {
    if (object.kind === 'group') return { ...object, children: object.children.map(free) };
    const shown = objects.get(object.id);
    if (!object.auto || !shown || !ids.has(object.id)) return object;
    if (shown.kind === 'art' && shown.offset === 'place') {
      return { ...shown, auto: false, offset: requestOf(shown, doc).offset };
    }
    return { ...shown, auto: false };
  };
  return { ...doc, objects: doc.objects.map(free) };
}
