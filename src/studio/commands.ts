import * as act from '../editor/actions.ts';
import type { Editor } from '../editor/editor.ts';
import { putOnShape } from '../editor/lines.ts';
import type { Alignment } from '../editor/snap.ts';
import * as tree from '../editor/tree.ts';

/** Everything that can be done to a selection, for the keyboard, the menus and the panels alike. */

export interface Command {
  id: string;
  name: string;
  /** As a person reads it. Mod is Command on a Mac and Control elsewhere. */
  keys?: string;
  can?(editor: Editor): boolean;
  run(editor: Editor): void;
}

const some = ({ view }: Editor) => view.selection.length > 0;
/** Something that may be moved. */
const loose = ({ view: { doc, selection } }: Editor) =>
  selection.some((id) => !tree.isHeld(doc, id));
const several = ({ view }: Editor) => view.selection.length > 1;
const objects = ({ view: { doc, selection } }: Editor) =>
  selection.flatMap((id) => tree.find(doc, id) ?? []);
/** The ids of one text and one shape, when just those are selected. */
const textAndShape = (editor: Editor): [string, string] | null => {
  const chosen = objects(editor);
  const [text, shape] = [
    chosen.find(({ kind }) => kind === 'text'),
    chosen.find(({ kind }) => kind === 'shape'),
  ];
  return chosen.length === 2 && text && shape ? [text.id, shape.id] : null;
};

/** The group around everything that is selected, if it is the same for all. */
const around = ({ view: { doc, selection } }: Editor) => {
  const groups = selection.map((id) => tree.groupsAround(doc, id).at(-1) ?? null);
  return groups.every((one) => one?.id === groups[0]?.id) ? (groups[0] ?? null) : undefined;
};
/** The next group in front of what is selected, among its neighbours. */
const groupAbove = (editor: Editor) => {
  const { doc, selection } = editor.view;
  const parent = around(editor);
  if (parent === undefined || selection.length === 0) return null;
  const list = parent ? parent.children : doc.objects;
  const top = list.findLastIndex(({ id }) => selection.includes(id));
  return list.slice(top + 1).find(({ kind }) => kind === 'group') ?? null;
};

const order = (step: tree.Step, name: string, keys: string): Command => ({
  ...{ id: step, name, keys, can: some },
  run: (editor) => editor.edit(name, (doc) => tree.reorder(doc, editor.view.selection, step)),
});

const align = (how: Alignment, name: string): Command => ({
  ...{ id: `align-${how}`, name, can: loose },
  run: (editor) =>
    editor.edit('Align', (doc, shown) =>
      act.align(doc, shown, editor.view.selection, how, several(editor) ? 'selection' : 'margins'),
    ),
});

export const COMMANDS = {
  undo: {
    ...{ id: 'undo', name: 'Undo', keys: 'Mod+Z' },
    can: ({ view }) => view.steps.undo !== null,
    run: (editor) => editor.undo(),
  },
  redo: {
    ...{ id: 'redo', name: 'Redo', keys: 'Mod+Shift+Z' },
    can: ({ view }) => view.steps.redo !== null,
    run: (editor) => editor.redo(),
  },
  selectAll: {
    ...{ id: 'select-all', name: 'Select all', keys: 'Mod+A' },
    run: (editor) => editor.select(act.all(editor.doc, editor.shown, editor.view.inside)),
  },
  duplicate: {
    ...{ id: 'duplicate', name: 'Duplicate', keys: 'Mod+D', can: some },
    run: (editor) =>
      editor.put('Duplicate', act.duplicate(editor.doc, editor.shown, editor.view.selection)),
  },
  remove: {
    ...{ id: 'delete', name: 'Delete', keys: 'Delete' },
    can: (editor) => objects(editor).some(({ id }) => !tree.isLocked(editor.doc, id)),
    run: (editor) => {
      const ids = objects(editor).flatMap(({ id }) => (tree.isLocked(editor.doc, id) ? [] : [id]));
      editor.edit('Delete', (doc) => tree.remove(doc, ids));
    },
  },
  group: {
    ...{ id: 'group', name: 'Group', keys: 'Mod+G', can: several },
    run: (editor) => {
      const { doc, id } = tree.group(editor.doc, editor.view.selection);
      if (id !== null) editor.put('Group', { doc, ids: [id] });
    },
  },
  mask: {
    ...{ id: 'mask', name: 'Clip to the lowest one', keys: 'Mod+Alt+M', can: several },
    run: (editor) => {
      const { doc, id } = tree.group(editor.doc, editor.view.selection, true);
      if (id !== null) editor.put('Clip', { doc, ids: [id] });
    },
  },
  onLine: {
    ...{ id: 'on-line', name: 'Put the text on the shape' },
    can: (editor) => textAndShape(editor) !== null,
    run: (editor) => {
      const pair = textAndShape(editor);
      if (!pair) return;
      const [text, shape] = pair;
      editor.edit('Put text on a shape', (doc, seen) => putOnShape(doc, seen, text, shape));
      editor.select([text]);
    },
  },
  ungroup: {
    ...{ id: 'ungroup', name: 'Ungroup', keys: 'Mod+Shift+G' },
    can: (editor) => objects(editor).some(({ kind }) => kind === 'group'),
    run: (editor) => {
      const { selection } = editor.view;
      const { doc, freed } = tree.ungroup(editor.doc, selection);
      const kept = selection.filter((id) => tree.find(doc, id));
      editor.put('Ungroup', { doc, ids: [...kept, ...freed] });
    },
  },
  intoGroup: {
    ...{ id: 'into-group', name: 'Move into the group above' },
    can: (editor) => groupAbove(editor) !== null,
    run: (editor) => {
      const goal = groupAbove(editor);
      const { doc, selection: ids } = editor.view;
      if (!goal) return;
      // The lowest one of a clipped group is its shape, and stays that.
      const under = goal.kind === 'group' && goal.masked ? 1 : 0;
      editor.put('Move into a group', { doc: tree.moveTo(doc, ids, goal.id, under), ids });
    },
  },
  outOfGroup: {
    ...{ id: 'out-of-group', name: 'Move out of the group' },
    can: (editor) => Boolean(around(editor)),
    run: (editor) => {
      const { doc, selection: ids } = editor.view;
      const left = around(editor);
      if (!left) return;
      const outer = tree.groupsAround(doc, left.id).at(-1) ?? null;
      const list = outer ? outer.children : doc.objects;
      const under = list.findIndex(({ id }) => id === left.id) + 1;
      const next = tree.moveTo(doc, ids, outer?.id ?? null, under);
      editor.put('Move out of a group', { doc: next, ids });
    },
  },
  front: order('front', 'Bring to front', 'Shift+]'),
  forward: order('forward', 'Bring forward', ']'),
  backward: order('backward', 'Send backward', '['),
  back: order('back', 'Send to back', 'Shift+['),
  lock: {
    ...{ id: 'lock', name: 'Lock', keys: 'Mod+L' },
    can: (editor) => objects(editor).some(({ locked }) => !locked),
    run: (editor) => editor.edit('Lock', (doc) => act.lock(doc, editor.view.selection, true)),
  },
  unlock: {
    ...{ id: 'unlock', name: 'Unlock', keys: 'Mod+Shift+L' },
    can: (editor) => objects(editor).some(({ locked }) => locked),
    run: (editor) => editor.edit('Unlock', (doc) => act.lock(doc, editor.view.selection, false)),
  },
  hide: {
    ...{ id: 'hide', name: 'Hide', keys: 'Mod+Shift+H', can: some },
    run: (editor) => editor.edit('Hide', (doc) => act.show(doc, editor.view.selection, false)),
  },
  flipX: {
    ...{ id: 'flip-x', name: 'Flip across', keys: 'Shift+H', can: loose },
    run: (editor) =>
      editor.edit('Flip', (doc, shown) => act.flip(doc, shown, editor.view.selection, 'x')),
  },
  flipY: {
    ...{ id: 'flip-y', name: 'Flip upside down', keys: 'Shift+V', can: loose },
    run: (editor) =>
      editor.edit('Flip', (doc, shown) => act.flip(doc, shown, editor.view.selection, 'y')),
  },
  toLayout: {
    ...{ id: 'to-layout', name: 'Put back in the layout' },
    can: ({ view }) =>
      view.doc.layout !== null &&
      tree.leavesIn(view.doc, view.selection).some(({ role, auto }) => role && !auto),
    run: (editor) => editor.edit('Put back', (doc) => act.toLayout(doc, editor.view.selection)),
  },
  outOfLayout: {
    ...{ id: 'out-of-layout', name: 'Take out of the layout' },
    can: ({ view }) =>
      view.doc.layout !== null &&
      tree.leavesIn(view.doc, view.selection).some(({ role, auto }) => role && auto),
    run: (editor) =>
      editor.edit('Take out', (doc, shown) => act.outOfLayout(doc, shown, editor.view.selection)),
  },
  alignLeft: align('left', 'Align left'),
  alignCentre: align('centre', 'Align centres'),
  alignRight: align('right', 'Align right'),
  alignTop: align('top', 'Align top'),
  alignMiddle: align('middle', 'Align middles'),
  alignBottom: align('bottom', 'Align bottom'),
  spreadAcross: {
    ...{ id: 'spread-x', name: 'Space evenly across' },
    can: (editor) => editor.view.selection.length > 2 && loose(editor),
    run: (editor) =>
      editor.edit('Distribute', (doc, shown) =>
        act.distribute(doc, shown, editor.view.selection, 'x'),
      ),
  },
  spreadDown: {
    ...{ id: 'spread-y', name: 'Space evenly down' },
    can: (editor) => editor.view.selection.length > 2 && loose(editor),
    run: (editor) =>
      editor.edit('Distribute', (doc, shown) =>
        act.distribute(doc, shown, editor.view.selection, 'y'),
      ),
  },
} satisfies Record<string, Command>;

const LIST: readonly Command[] = Object.values(COMMANDS);

export interface Press {
  key: string;
  code: string;
  mod: boolean;
  shift: boolean;
  alt: boolean;
}

/**
 * The Latin letter of a key, in lower case. What is written on it counts. Its
 * place is only for keyboards that write no Latin letters, and for a Mac's
 * Option key, which turns them into signs.
 */
export const letterOf = ({ key, code, alt }: Pick<Press, 'key' | 'code' | 'alt'>): string => {
  if (/^[a-z]$/i.test(key)) return key.toLowerCase();
  // On Dvorak a semicolon is where others have their Z, and is a semicolon all the same.
  if (/^[!-~]$/.test(key) && !alt) return '';
  return (/^Key([A-Z])$/.exec(code)?.[1] ?? '').toLowerCase();
};

/** Whether a shortcut such as `Mod+Shift+G` was pressed. */
export function isPressed(keys: string, press: Press): boolean {
  const parts = keys.split('+');
  const key = parts.at(-1) as string;
  // Many keyboards write a bracket with AltGr or Option, which are no part of the shortcut then.
  if (/^[[\]]$/.test(press.key) && press.alt) return keys === press.key;
  if (parts.includes('Mod') !== press.mod) return false;
  if (parts.includes('Shift') !== press.shift || parts.includes('Alt') !== press.alt) return false;
  if (key === 'Delete') return press.key === 'Delete' || press.key === 'Backspace';
  // Brackets move with the keyboard's language, their place on it does not.
  if (key === ']') return press.key === ']' || press.code === 'BracketRight';
  if (key === '[') return press.key === '[' || press.code === 'BracketLeft';
  return letterOf(press) === key.toLowerCase();
}

/** Runs the command that belongs to a key. False when there is none, or nothing for it to do. */
export function runKey(editor: Editor, press: Press): boolean {
  const { undo, redo } = COMMANDS;
  if (press.mod && !press.shift && !press.alt && letterOf(press) === 'y') {
    if (redo.can(editor)) redo.run(editor);
    return true;
  }
  const command = LIST.find(({ keys }) => keys !== undefined && isPressed(keys, press));
  if (!command) return false;
  if (command.can && !command.can(editor)) return command === undo || command === redo;
  command.run(editor);
  return true;
}

const mac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform);

/** A shortcut in the signs of this computer. */
export const written = (keys: string): string =>
  mac
    ? keys.replace('Mod+', '⌘').replace('Shift+', '⇧').replace('Alt+', '⌥').replace('Delete', '⌫')
    : keys.replace('Mod', 'Ctrl');
