import type { Patch } from '../doc/arrange.ts';
import { detach } from '../doc/detach.ts';
import { same } from '../doc/page.ts';
import type { Doc, Leaf, TextObject, TextStyle } from '../doc/types.ts';
import type { Evaluated } from '../scene/evaluate.ts';
import { leavesIn, update } from './tree.ts';

/**
 * Edits objects as they are seen, which for those in the layout is not as they
 * are stored. An edit to something the layout decides takes the object out of
 * it, at the place it had. Any other edit leaves it in.
 */
export function adjust(
  doc: Doc,
  shown: Evaluated,
  ids: Iterable<string>,
  change: (object: Leaf) => Leaf,
): Doc {
  const free = new Set<string>();
  const edits = new Map<string, Record<string, unknown>>();
  for (const stored of leavesIn(doc, ids)) {
    const seen = shown.objects.get(stored.id) ?? stored;
    const next = change(seen);
    const edit = difference(seen, next);
    if (!edit) continue;
    edits.set(stored.id, edit);
    if (stored.auto && decided(edit, shown.arranged.get(stored.id))) free.add(stored.id);
  }
  if (edits.size === 0) return doc;
  const base = free.size ? detach(doc, free, shown) : doc;
  return update(base, edits.keys(), (object) => {
    const edit = edits.get(object.id) as Record<string, unknown>;
    const { style, ...rest } = edit;
    const out: Record<string, unknown> = { ...object, ...rest };
    if (style) out.style = { ...(object as TextObject).style, ...(style as Partial<TextStyle>) };
    for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
    return out as unknown as Leaf;
  });
}

/** What changed, by key. Styles are compared one setting at a time. */
export function difference(seen: Leaf, next: Leaf): Record<string, unknown> | null {
  const edit = changes(seen, next);
  if (seen.kind === 'text' && next.kind === 'text' && edit.style) {
    edit.style = changes(seen.style, next.style);
  }
  return Object.keys(edit).length ? edit : null;
}

function changes(before: object, after: object): Record<string, unknown> {
  const [one, two] = [before as Record<string, unknown>, after as Record<string, unknown>];
  const keys = new Set([...Object.keys(one), ...Object.keys(two)]);
  return Object.fromEntries(
    [...keys].filter((key) => !same(one[key], two[key])).map((key) => [key, two[key]]),
  );
}

/** Whether an edit goes against the layout: where the object is, or something it was given. */
function decided(edit: Record<string, unknown>, patch: Patch | undefined): boolean {
  return Object.keys(edit).some((key) => {
    if (key === 'place') return true;
    if (!patch) return false;
    if (key !== 'style') return key in patch;
    return Object.keys(edit.style as object).some((part) => part in (patch.style ?? {}));
  });
}
