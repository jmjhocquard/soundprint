import type { Doc } from '../doc/types.ts';
import * as act from '../editor/actions.ts';
import type { Editor, Lately, View } from '../editor/editor.ts';
import { boundsOfAll } from '../editor/geometry.ts';
import { nameOf } from '../editor/names.ts';
import { find } from '../editor/tree.ts';

/** What the sheet was like when something was last said about it. */
export interface Moment {
  doc: Doc;
  selection: readonly string[];
  lately: Lately | null;
}

export const momentOf = ({ doc, view: { selection }, lately }: Editor): Moment => ({
  ...{ doc, selection, lately },
});

export interface Hearing {
  /** Whether the keyboard is on the sheet or in the list. Other controls speak for themselves. */
  steps: boolean;
  /** Not in the list of layers, which reads out what it goes to. */
  selection: boolean;
}

/** What somebody who cannot see the sheet has to be told, or nothing. */
export function spoken(
  before: Moment,
  { lately }: Moment,
  view: View,
  length: (millimetres: number) => string,
  hears: Hearing,
): string {
  const { doc, shown, selection } = view;
  const parts: string[] = [];
  if (lately && lately !== before.lately && doc !== before.doc) {
    const { how, label } = lately;
    if (how !== 'did') parts.push(`${how === 'undid' ? 'Undone' : 'Redone'}: ${label}`);
    else if (hears.steps) {
      parts.push(label);
      const box = label === 'Move' && boundsOfAll(act.seen(doc, shown, selection));
      if (box) parts.push(`Left ${length(box.left)}, top ${length(box.top)}`);
    }
  }
  const same =
    selection.length === before.selection.length &&
    selection.every((id, i) => id === before.selection[i]);
  if (!same && hears.selection) {
    const [only] = selection.flatMap((id) => find(doc, id) ?? []);
    if (!only) parts.push('Nothing selected');
    else if (selection.length > 1) parts.push(`${selection.length} objects selected`);
    else parts.push(`${nameOf(doc, shown, only)} selected`);
  }
  return parts.map((part) => `${part}.`).join(' ');
}
