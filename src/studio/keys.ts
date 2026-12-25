import { nudgeOf } from '../doc/formats.ts';
import * as act from '../editor/actions.ts';
import type { Editor } from '../editor/editor.ts';
import { find, groupsAround, isHeld } from '../editor/tree.ts';
import { isPressed, type Press, runKey } from './commands.ts';
import type { Tool } from './hand.ts';

/**
 * Where a key was pressed. Someone who types gets every key. On a slider or a
 * button only shortcuts with Control or Command count, so no single key does
 * something to the sheet that was meant for the control.
 */
export type Focus = 'typing' | 'control' | 'sheet';

export interface KeyHost {
  editor: Editor;
  /** Whether a pointer is changing something right now. */
  busy(): boolean;
  /** Calls off what the pointer is doing. */
  cancel(): void;
  /** Goes into an object: its words, or a group. */
  enter(id: string): void;
  /** What Escape does once nothing is left to let go of. False when that is nothing. */
  leave(): boolean;
  tool(tool: Tool): void;
  /** Adds what the tool draws, in the middle of what is seen. False when it draws nothing. */
  place(): boolean;
  /** Moves the view, in steps. False when the keyboard is not on the sheet itself. */
  pan(x: number, y: number): boolean;
  /** Whether keys without Control or Command do something. They get in the way of dictation. */
  singles(): boolean;
  /** Shows or hides something, or turns lining up on or off. */
  toggle(what: Sight): void;
  /** Starts or stops the sound. */
  play(): void;
  /** While the space bar is down, the pointer moves the view. */
  glide(on: boolean): void;
  /** Counts the times a pointer has moved the view. */
  moves(): number;
  /** Whether only the picture is shown, so that nothing on it can be changed. */
  previewing(): boolean;
  fit(): void;
  zoomBy(way: 1 | -1): void;
  zoomTo(share: number): void;
  /** Shows the selection as large as it fits. */
  look(): void;
  save(): void;
  open(): void;
  export(): void;
  /** Lists the shortcuts. */
  help(): void;
}

export interface KeyPress extends Press {
  repeat: boolean;
}

/** One letter for each tool, as other studios have them. */
export const TOOL_KEYS = {
  ...{ v: 'select', h: 'pan', t: 'text', a: 'art' },
  ...{ r: 'rect', o: 'ellipse', l: 'line' },
} as const satisfies Record<string, Tool>;

/** What is seen while working. */
export const SIGHT_KEYS = [
  { id: 'rulers', keys: 'Shift+R' },
  { id: 'guides', keys: 'Shift+G' },
  { id: 'snap', keys: 'Shift+S' },
  { id: 'layers', keys: 'Shift+L' },
  { id: 'settings', keys: 'Shift+I' },
  { id: 'preview', keys: 'P' },
  { id: 'full', keys: 'Shift+F' },
] as const;
export type Sight = (typeof SIGHT_KEYS)[number]['id'];

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Turns keys into edits. It knows nothing of React or the DOM. */
export class Keys {
  readonly #host: KeyHost;
  #nudging = false;
  /** What `moves` was when the space bar went down. */
  #space: number | null = null;

  constructor(host: KeyHost) {
    this.#host = host;
  }

  /** True when the key did something, or the browser's own use of it would get in the way. */
  down(press: KeyPress, focus: Focus): boolean {
    const { editor, busy, cancel } = this.#host;
    if (focus === 'typing') return false;
    if (busy()) {
      if (press.key === 'Escape') cancel();
      // Nothing else changes the sheet while something on it is held.
      return press.key === 'Escape' || press.mod;
    }
    if (press.key === ' ' && focus === 'sheet' && !press.mod && !press.alt) {
      if (press.repeat || this.#space !== null) return true;
      this.#space = this.#host.moves();
      this.#host.glide(true);
      return true;
    }
    if (!press.mod && isCharacter(press) && !this.#host.singles()) return false;
    if (press.mod && !press.alt && this.#file(press)) return true;
    if (press.key === '?' && focus === 'sheet' && !press.mod) {
      if (!press.repeat) this.#host.help();
      return true;
    }
    if (this.#host.previewing()) return this.#look(press);
    // Escape lets go of an object from its settings too. Lists and menus keep it for themselves.
    if (focus === 'control' && !press.mod && press.key !== 'Escape') return false;
    if (!press.mod && !press.alt && this.#plain(press)) return true;
    const again = press.mod && /^[zy]$/i.test(press.key);
    if (press.repeat && !again) return press.mod && isLetter(press);
    return runKey(editor, press);
  }

  up(key: string): void {
    if (key === ' ' && this.#space !== null) {
      // Held to move the view it does that. Tapped, it plays.
      const moved = this.#host.moves() !== this.#space;
      this.#space = null;
      this.#host.glide(false);
      if (!moved) this.#host.play();
      return;
    }
    if (key in ARROWS) this.#rest();
  }

  /** Nothing is held any more, as when the window loses the keyboard. */
  release(): void {
    if (this.#space !== null) this.#host.glide(false);
    this.#space = null;
    this.#rest();
  }

  /** Ends a row of steps with the arrow keys. */
  #rest(): void {
    if (!this.#nudging) return;
    this.#nudging = false;
    // The pointer has an edit of its own by now, which is not over yet.
    if (!this.#host.busy()) this.#host.editor.settle();
  }

  #file({ key, shift, repeat }: KeyPress): boolean {
    const { save, open, export: exportIt } = this.#host;
    const letter = key.toLowerCase();
    const run = !shift && letter === 's' ? save : !shift && letter === 'o' ? open : null;
    const what = shift && letter === 'e' ? exportIt : run;
    if (!what) return false;
    if (!repeat) what();
    return true;
  }

  /** Of a preview one can only change how large it is, and leave it. */
  #look(press: KeyPress): boolean {
    if (press.mod || press.alt) return false;
    if (/^p$/i.test(press.key) || press.key === 'Escape') {
      if (!press.repeat) this.#host.toggle('preview');
      return true;
    }
    if (isPressed('Shift+F', press)) {
      if (!press.repeat) this.#host.toggle('full');
      return true;
    }
    return this.#zoom(press.key);
  }

  #plain(press: KeyPress): boolean {
    const { editor, enter } = this.#host;
    const { selection } = editor.view;
    const arrow = ARROWS[press.key];
    if (arrow) return this.#nudge(arrow, press.shift);
    switch (press.key) {
      case 'Enter': {
        // Held, it would open at once what it has just added.
        if (press.repeat || this.#host.place()) return true;
        const [only] = selection;
        if (selection.length !== 1 || only === undefined) return false;
        enter(only);
        return true;
      }
      case 'Escape':
        return this.#escape();
      default:
        return this.#zoom(press.key) || this.#sight(press) || this.#tool(press);
    }
  }

  #zoom(key: string): boolean {
    const { zoomBy, zoomTo, look } = this.#host;
    switch (key) {
      case '+':
      case '=':
        zoomBy(1);
        return true;
      case '-':
        zoomBy(-1);
        return true;
      case '0':
        this.#host.fit();
        return true;
      case '1':
        zoomTo(1);
        return true;
      case '2':
        look();
        return true;
      default:
        return false;
    }
  }

  #sight(press: KeyPress): boolean {
    const what = SIGHT_KEYS.find(({ keys }) => isPressed(keys, press))?.id;
    if (!what) return false;
    if (!press.repeat) this.#host.toggle(what);
    return true;
  }

  #tool({ key, code, shift, repeat }: KeyPress): boolean {
    // As with shortcuts, the place of a key counts only where it has no Latin letter.
    const letter = (/^[a-z]$/i.test(key) ? key : code.replace(/^Key/, '')).toLowerCase();
    const tool: Tool | undefined = TOOL_KEYS[letter as keyof typeof TOOL_KEYS];
    if (!tool || shift || repeat) return false;
    this.#host.tool(tool);
    return true;
  }

  #nudge([x, y]: readonly [number, number], far: boolean): boolean {
    const { editor, pan } = this.#host;
    if (editor.view.selection.length === 0) return pan(far ? x * 5 : x, far ? y * 5 : y);
    const ids = editor.view.selection.filter((id) => !isHeld(editor.doc, id));
    if (ids.length === 0) return false;
    const step = nudgeOf(editor.doc.page.unit) * (far ? 10 : 1);
    this.#nudging = true;
    editor.edit('Move', (doc, shown) => act.move(doc, shown, ids, x * step, y * step), 'nudge');
    return true;
  }

  /** One step out at a time: the tool, the group, the selection. */
  #escape(): boolean {
    const { editor, leave } = this.#host;
    if (leave()) return true;
    const { selection, inside, doc } = editor.view;
    if (inside !== null && find(doc, inside)) {
      editor.select([inside], groupsAround(doc, inside).at(-1)?.id ?? null);
      return true;
    }
    if (selection.length === 0) return false;
    editor.select([]);
    return true;
  }
}

const isLetter = ({ key }: Press) => /^[a-z]$/i.test(key);
/** Whether a key writes something, unlike Enter, Delete or an arrow. */
const isCharacter = ({ key }: Press) => key !== ' ' && [...key].length === 1;

const TYPED =
  'textarea, select, [contenteditable], input:not([type]), input[type="text"], input[type="search"], input[type="number"], input[type="url"], input[type="color"]';

/** These have the keyboard to themselves. */
export const ALONE = '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]';

export function focusOf(target: EventTarget | null): Focus {
  if (!(target instanceof Element) || target === document.body) return 'sheet';
  if (target.closest(`${TYPED}, ${ALONE}`)) return 'typing';
  // A button on the sheet is still a button: Space and Enter press it.
  return target.closest('button, a, [data-keys]')?.matches('[data-keys]') ? 'sheet' : 'control';
}
