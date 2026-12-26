import { COMMANDS, type Command } from './commands.ts';
import { SIGHT_KEYS, type Sight, type TOOL_KEYS } from './keys.ts';

export interface Shortcut {
  name: string;
  keys: readonly string[];
}

const of = (...commands: readonly Command[]): Shortcut[] =>
  commands.flatMap(({ name, keys }) => (keys ? [{ name, keys: [keys] }] : []));

const TOOLS: Record<keyof typeof TOOL_KEYS, string> = {
  v: 'Select',
  h: 'Move the view',
  t: 'Text',
  a: 'Artwork',
  r: 'Rectangle',
  o: 'Ellipse',
  l: 'Line',
};
const SIGHTS: Record<Sight, string> = {
  rulers: 'Rulers',
  guides: 'Margins, grid and guides',
  snap: 'Line up while moving',
  layers: 'Layers panel',
  settings: 'Settings panel',
  preview: 'Preview',
  full: 'Full screen',
};

/** Every key the studio answers to, as the help and the guide list them. */
export const SHORTCUTS: readonly { name: string; shortcuts: readonly Shortcut[] }[] = [
  {
    name: 'Sound and document',
    shortcuts: [
      { name: 'Play or pause', keys: ['Space'] },
      { name: 'Open a file', keys: ['Mod+O'] },
      { name: 'Save as a file', keys: ['Mod+S'] },
      { name: 'Export', keys: ['Mod+Shift+E'] },
      { name: COMMANDS.undo.name, keys: [COMMANDS.undo.keys] },
      { name: COMMANDS.redo.name, keys: [COMMANDS.redo.keys, 'Mod+Y'] },
      { name: 'Next part of the window', keys: ['F6'] },
      { name: 'The part before it', keys: ['Shift+F6'] },
      { name: 'These shortcuts', keys: ['?'] },
    ],
  },
  {
    name: 'Tools',
    shortcuts: [
      ...Object.entries(TOOLS).map(([key, name]) => ({ name, keys: [key.toUpperCase()] })),
      { name: 'Add one in the middle, with a tool chosen', keys: ['Enter'] },
    ],
  },
  {
    name: 'Edit',
    shortcuts: [
      { name: 'Edit words, or go into a group', keys: ['Enter'] },
      { name: 'Let go, one step out', keys: ['Escape'] },
      { name: 'Copy', keys: ['Mod+C'] },
      { name: 'Cut', keys: ['Mod+X'] },
      { name: 'Paste', keys: ['Mod+V'] },
      ...of(COMMANDS.duplicate, COMMANDS.remove, COMMANDS.selectAll),
    ],
  },
  {
    name: 'Move and group',
    shortcuts: [
      { name: 'Move a little', keys: ['Arrows'] },
      { name: 'Move ten times as far', keys: ['Shift+Arrows'] },
      ...of(COMMANDS.group, COMMANDS.ungroup, COMMANDS.mask),
    ],
  },
  {
    name: 'Order and lock',
    shortcuts: [
      ...of(COMMANDS.front, COMMANDS.forward, COMMANDS.backward, COMMANDS.back),
      ...of(COMMANDS.lock, COMMANDS.unlock, COMMANDS.hide, COMMANDS.flipX, COMMANDS.flipY),
    ],
  },
  {
    name: 'List of layers',
    shortcuts: [
      { name: 'Select the next one', keys: ['Up', 'Down'] },
      { name: 'Select several in a row', keys: ['Shift+Up', 'Shift+Down'] },
      { name: 'Open a group, or go to its lock and its eye', keys: ['Right'] },
      { name: 'Go back, or close a group', keys: ['Left'] },
      { name: 'Rename', keys: ['F2'] },
    ],
  },
  {
    name: 'Edge of a panel',
    shortcuts: [
      { name: 'Make it larger or smaller', keys: ['Arrows'] },
      { name: 'As small or as large as it goes', keys: ['Home', 'End'] },
      { name: 'Close it', keys: ['Enter'] },
    ],
  },
  {
    name: 'View',
    shortcuts: [
      { name: 'Closer', keys: ['+'] },
      { name: 'Further away', keys: ['-'] },
      { name: 'The whole sheet', keys: ['0'] },
      { name: 'Actual size', keys: ['1'] },
      { name: 'What is selected', keys: ['2'] },
      { name: 'Move the view', keys: ['Space+drag'] },
      { name: 'Move the view, with nothing selected', keys: ['Arrows'] },
      ...SIGHT_KEYS.map(({ id, keys }) => ({ name: SIGHTS[id], keys: [keys] })),
    ],
  },
];
