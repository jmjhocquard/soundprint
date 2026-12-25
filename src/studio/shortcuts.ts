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
  guides: 'Guides and grid',
  snap: 'Line up while dragging',
  layers: 'Layers panel',
  settings: 'Settings panel',
  preview: 'Preview without aids',
  full: 'Full screen',
};

/** Every key the studio answers to, as the help and the guide list them. */
export const SHORTCUTS: readonly { name: string; shortcuts: readonly Shortcut[] }[] = [
  {
    name: 'Sound and document',
    shortcuts: [
      { name: 'Play or stop', keys: ['Space'] },
      { name: 'Open a file', keys: ['Mod+O'] },
      { name: 'Save as a file', keys: ['Mod+S'] },
      { name: 'Export', keys: ['Mod+Shift+E'] },
      { name: COMMANDS.undo.name, keys: [COMMANDS.undo.keys] },
      { name: COMMANDS.redo.name, keys: [COMMANDS.redo.keys, 'Mod+Y'] },
      { name: 'These shortcuts', keys: ['?'] },
    ],
  },
  {
    name: 'Tools',
    shortcuts: Object.entries(TOOLS).map(([key, name]) => ({ name, keys: [key.toUpperCase()] })),
  },
  {
    name: 'Selected objects',
    shortcuts: [
      { name: 'Move a little', keys: ['Arrows'] },
      { name: 'Move ten times as far', keys: ['Shift+Arrows'] },
      { name: 'Edit words, or go into a group', keys: ['Enter'] },
      { name: 'Let go, one step out', keys: ['Escape'] },
      { name: 'Copy', keys: ['Mod+C'] },
      { name: 'Cut', keys: ['Mod+X'] },
      { name: 'Paste', keys: ['Mod+V'] },
      ...of(COMMANDS.duplicate, COMMANDS.remove, COMMANDS.selectAll),
      ...of(COMMANDS.group, COMMANDS.ungroup, COMMANDS.mask),
      ...of(COMMANDS.front, COMMANDS.forward, COMMANDS.backward, COMMANDS.back),
      ...of(COMMANDS.lock, COMMANDS.unlock, COMMANDS.hide, COMMANDS.flipX, COMMANDS.flipY),
    ],
  },
  {
    name: 'View',
    shortcuts: [
      { name: 'Closer', keys: ['+'] },
      { name: 'Further away', keys: ['-'] },
      { name: 'The whole sheet', keys: ['0'] },
      { name: 'Real size', keys: ['1'] },
      { name: 'What is selected', keys: ['2'] },
      { name: 'Move the view', keys: ['Space+drag'] },
      ...SIGHT_KEYS.map(({ id, keys }) => ({ name: SIGHTS[id], keys: [keys] })),
    ],
  },
];
