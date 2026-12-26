import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SoundMap } from '../src/audio/soundmap.ts';
import { fromClassic } from '../src/doc/classic.ts';
import { readDoc } from '../src/doc/read.ts';
import type { Doc, DocObject, ShapeObject, TextObject } from '../src/doc/types.ts';
import { Editor } from '../src/editor/editor.ts';
import { addGuide, dropGuide, MOST_GUIDES } from '../src/editor/guides.ts';
import { newImage } from '../src/editor/make.ts';
import * as tree from '../src/editor/tree.ts';
import { wordsOf, write } from '../src/editor/words.ts';
import type { FontLibrary } from '../src/fonts/library.ts';
import { type ArtWanted, evaluate, type Resources } from '../src/scene/evaluate.ts';
import type { ArtStore } from '../src/studio/artwork.ts';
import type { Camera } from '../src/studio/camera.ts';
import { COMMANDS, isPressed, type Press, runKey, written } from '../src/studio/commands.ts';
import { pngChoices, stemOf } from '../src/studio/files.ts';
import { Hand, type HandHost, type Tool, type Touch } from '../src/studio/hand.ts';
import { type Focus, type KeyHost, type KeyPress, Keys } from '../src/studio/keys.ts';
import { ticksOf } from '../src/studio/ruler.ts';
import { NotReadyError, Session, type Sound } from '../src/studio/session.ts';
import { presetsNeed, roomsFor, SIZES } from '../src/studio/shell.ts';
import { readSights } from '../src/studio/useSights.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { PRESETS } from '../src/v1/presets.ts';
import { openingSettings } from '../src/v1/settings.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});
const resources = (): Resources => ({ faces, sound: () => demoMap('ballast'), art: () => [] });

const sheet = (): Doc =>
  fromClassic(
    openingSettings({ title: 'Ballast', artist: 'Someone', note: '' }, PRESETS[0]?.id ?? ''),
    { id: 'ballast', name: 'ballast.wav' },
  );
const box = (id: string, x: number, y: number, width = 20, height = 20): ShapeObject => ({
  ...{ kind: 'shape', id, shape: 'rect', opacity: 1, blend: 'normal' },
  place: { x, y, width, height, turn: 0, flipX: false, flipY: false },
  ...{ fill: 'ink1', stroke: 'none', strokeWidth: 0 },
});
const plain = (...objects: DocObject[]): Doc => ({ ...sheet(), layout: null, objects });
const placeOf = (editor: Editor, id: string) => (tree.find(editor.doc, id) as ShapeObject).place;
const ids = (editor: Editor) => editor.doc.objects.map(({ id }) => id);

const press = (keys: string, more: Partial<KeyPress> = {}): KeyPress => {
  const parts = keys.split('+');
  const key = parts.at(-1) || '+';
  return {
    ...{ key, code: '', repeat: false },
    ...{ mod: parts.includes('Mod'), shift: parts.includes('Shift'), alt: parts.includes('Alt') },
    ...more,
  };
};

describe('shortcuts', () => {
  const pressed = (keys: string, one: Partial<Press>) =>
    isPressed(keys, { ...press(keys), key: '', code: '', ...one });

  it('go by the letter on the key, wherever it is', () => {
    // The key labelled Q on a French keyboard is where an English one has A.
    expect(pressed('Mod+A', { key: 'q', code: 'KeyA' })).toBe(false);
    expect(pressed('Mod+A', { key: 'a', code: 'KeyQ' })).toBe(true);
    expect(pressed('Mod+Z', { key: 'w', code: 'KeyZ' })).toBe(false);
  });

  it('go by the place of the key where letters are not Latin, or Alt changes them', () => {
    expect(pressed('Mod+Z', { key: 'я', code: 'KeyZ' })).toBe(true);
    expect(pressed('Mod+Alt+M', { key: 'µ', code: 'KeyM' })).toBe(true);
    expect(pressed('Shift+]', { key: '}', code: 'BracketRight' })).toBe(true);
  });

  it('take brackets however a keyboard writes them', () => {
    // AltGr counts as Control and Alt in some browsers, and Option as Alt on a Mac.
    expect(isPressed(']', { ...press('Mod+Alt+]'), code: 'Minus' })).toBe(true);
    expect(isPressed('[', { ...press('Shift+Alt+['), code: 'Digit5' })).toBe(true);
    expect(isPressed('Shift+[', { ...press('Shift+Alt+['), code: 'Digit5' })).toBe(false);
  });

  it('need exactly their own modifiers', () => {
    // On Dvorak the place of Z holds a semicolon. On a Mac, Option writes signs that no key shows.
    expect(isPressed('Mod+Z', { ...press('Mod+;'), code: 'KeyZ' })).toBe(false);
    expect(isPressed('Mod+Alt+L', { ...press('Mod+Alt+@'), code: 'KeyL' })).toBe(true);
    expect(isPressed('Mod+Z', press('Mod+Shift+z'))).toBe(false);
    expect(isPressed('Shift+H', press('h'))).toBe(false);
    expect(isPressed('Delete', press('Backspace'))).toBe(true);
  });

  it('are never given twice, and never to a key the browser cannot spare', () => {
    const keys = Object.values(COMMANDS).flatMap((command) =>
      'keys' in command ? [command.keys] : [],
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const taken of ['Mod+W', 'Mod+T', 'Mod+N', 'Mod+C', 'Mod+V', 'Mod+X', 'Mod+S', 'Mod+O']) {
      expect(keys).not.toContain(taken);
    }
    expect(written('Mod+Shift+Z')).toBe('Ctrl+Shift+Z');
  });
});

describe('commands', () => {
  const start = (...objects: DocObject[]) => new Editor(plain(...objects), resources());

  it('do what they say, each as one step', () => {
    const editor = start(box('a', 20, 20), box('b', 60, 60), box('c', 100, 100));
    expect(runKey(editor, press('Mod+a'))).toBe(true);
    expect(editor.view.selection).toStrictEqual(['a', 'b', 'c']);
    editor.select(['a']);
    runKey(editor, press('Shift+}', { code: 'BracketRight' }));
    expect(ids(editor)).toStrictEqual(['b', 'c', 'a']);
    runKey(editor, press('['));
    expect(ids(editor)).toStrictEqual(['b', 'a', 'c']);
    runKey(editor, press('Mod+d'));
    expect(editor.doc.objects).toHaveLength(4);
    expect(editor.view.selection).not.toContain('a');
    runKey(editor, press('Delete'));
    expect(ids(editor)).toStrictEqual(['b', 'a', 'c']);
    editor.select(['a', 'b']);
    runKey(editor, press('Mod+g'));
    const [group] = editor.view.selection as [string];
    expect(tree.find(editor.doc, group)?.kind).toBe('group');
    runKey(editor, press('Mod+Shift+g'));
    expect(editor.view.selection).toStrictEqual(['b', 'a']);
    for (let i = 0; i < 6; i++) runKey(editor, press('Mod+z'));
    expect(ids(editor)).toStrictEqual(['a', 'b', 'c']);
    expect(editor.view.steps.undo).toBeNull();
  });

  it('move objects into a group and out of it without a drag', () => {
    const editor = start(box('a', 20, 20), box('b', 60, 60), box('c', 100, 100));
    editor.select(['b', 'c']);
    runKey(editor, press('Mod+g'));
    const [group] = editor.view.selection as [string];
    const inside = () => {
      const found = tree.find(editor.doc, group);
      return found?.kind === 'group' ? found.children.map(({ id }) => id) : [];
    };
    expect(COMMANDS.intoGroup.can(editor)).toBe(false);
    expect(COMMANDS.outOfGroup.can(editor)).toBe(false);
    editor.select(['a']);
    COMMANDS.intoGroup.run(editor);
    expect(ids(editor)).toStrictEqual([group]);
    expect(inside()).toStrictEqual(['a', 'b', 'c']);
    expect(editor.view.selection).toStrictEqual(['a']);
    COMMANDS.outOfGroup.run(editor);
    expect(ids(editor)).toStrictEqual([group, 'a']);
    expect(inside()).toStrictEqual(['b', 'c']);
    editor.undo();
    editor.undo();
    expect(ids(editor)).toStrictEqual(['a', group]);
  });

  it('leave locked objects where they are', () => {
    const editor = start({ ...box('a', 20, 20), locked: true }, box('b', 60, 60));
    editor.select(['a', 'b']);
    expect(COMMANDS.remove.can(editor)).toBe(true);
    runKey(editor, press('Delete'));
    expect(ids(editor)).toStrictEqual(['a']);
    editor.select(['a']);
    expect(runKey(editor, press('Delete'))).toBe(false);
    // The lock of a group holds what is in it.
    const inside = start({ ...box('a', 20, 20) }, box('b', 60, 60));
    inside.select(['a', 'b']);
    COMMANDS.group.run(inside);
    const [group] = ids(inside);
    inside.edit('Lock', (doc) =>
      tree.update(doc, [group as string], (o) => ({ ...o, locked: true })),
    );
    inside.select(['a'], group as string);
    expect(runKey(inside, press('Delete'))).toBe(false);
  });

  it('keep the browser from undoing something of its own when there is nothing to undo', () => {
    const editor = start(box('a', 20, 20));
    expect(runKey(editor, press('Mod+z'))).toBe(true);
    expect(runKey(editor, press('Mod+y'))).toBe(true);
    expect(runKey(editor, press('Mod+g'))).toBe(false);
  });
});

describe('a clipped group', () => {
  it('keeps its shape when something is moved into it', () => {
    const editor = new Editor(
      plain(box('photo', 0, 0), box('window', 40, 0), box('inside', 45, 5)),
      resources(),
    );
    editor.select(['window', 'inside']);
    COMMANDS.mask.run(editor);
    editor.select(['photo']);
    COMMANDS.intoGroup.run(editor);
    const [group] = editor.doc.objects;
    expect(group).toMatchObject({ kind: 'group', masked: true });
    expect(group?.kind === 'group' && group.children.map(({ id }) => id)).toEqual([
      ...['window', 'photo', 'inside'],
    ]);
  });
});

describe('keys', () => {
  let editor: Editor;
  let host: { [K in keyof KeyHost]: KeyHost[K] };
  let keys: Keys;
  let busy = false;
  let previewing = false;
  let moves = 0;
  beforeEach(() => {
    [busy, previewing, moves] = [false, false, 0];
    editor = new Editor(plain(box('a', 20, 20), box('b', 60, 60)), resources());
    host = {
      ...{ editor, busy: () => busy, cancel: vi.fn(), enter: vi.fn(), leave: () => false },
      ...{ tool: vi.fn(), fit: vi.fn(), zoomBy: vi.fn(), zoomTo: vi.fn(), look: vi.fn() },
      ...{ save: vi.fn(), open: vi.fn(), export: vi.fn(), help: vi.fn() },
      ...{ toggle: vi.fn(), previewing: () => previewing },
      ...{ play: vi.fn(), glide: vi.fn(), moves: () => moves },
      ...{ place: () => false, pan: () => false, singles: () => true },
    };
    keys = new Keys(host);
  });
  const down = (name: string, focus: Focus = 'sheet', more?: Partial<KeyPress>) =>
    keys.down(press(name, more), focus);

  it('move a selection in steps, and one undo takes back a whole row of them', () => {
    editor.select(['a']);
    for (let i = 0; i < 3; i++) down('ArrowRight', 'sheet', { repeat: i > 0 });
    down('Shift+ArrowDown');
    keys.up('ArrowRight');
    expect(placeOf(editor, 'a')).toMatchObject({ x: 23, y: 30 });
    down('ArrowLeft');
    keys.up('ArrowLeft');
    editor.undo();
    expect(placeOf(editor, 'a')).toMatchObject({ x: 23, y: 30 });
    editor.undo();
    expect(placeOf(editor, 'a')).toMatchObject({ x: 20, y: 20 });
  });

  it('do not move what is locked, and leave the arrows alone when nothing is selected', () => {
    expect(down('ArrowRight')).toBe(false);
    editor.edit('Lock', (doc) => tree.update(doc, ['a'], (o) => ({ ...o, locked: true })));
    editor.select(['a']);
    expect(down('ArrowRight')).toBe(false);
    expect(placeOf(editor, 'a').x).toBe(20);
  });

  it('never end a drag that began while an arrow was held', () => {
    editor.select(['a']);
    down('ArrowRight');
    busy = true;
    const drag = editor.gesture('Move');
    const by = (dx: number) => (doc: Doc) =>
      tree.update(doc, ['a'], (o) => ({ ...o, place: { ...o.place, x: 21 + dx } }));
    drag.to(by(5));
    keys.up('ArrowRight');
    drag.to(by(9));
    drag.end();
    expect(placeOf(editor, 'a').x).toBe(30);
    editor.undo();
    expect(placeOf(editor, 'a').x).toBe(21);
  });

  it('change nothing during a drag, except that Escape calls it off', () => {
    busy = true;
    editor.select(['a']);
    expect(down('Delete')).toBe(false);
    expect(down('Mod+z')).toBe(true);
    expect(ids(editor)).toStrictEqual(['a', 'b']);
    expect(down('Escape')).toBe(true);
    expect(host.cancel).toHaveBeenCalledOnce();
  });

  it('list themselves, but not while somebody types', () => {
    expect(down('?', 'typing')).toBe(false);
    expect(host.help).not.toHaveBeenCalled();
    expect(down('?')).toBe(true);
    expect(host.help).toHaveBeenCalledOnce();
  });

  it('belong to whoever types, and single ones to the control that has the focus', () => {
    editor.select(['a']);
    for (const name of ['Delete', 'ArrowLeft', 'Mod+z', 'Mod+s', 'Escape', '0']) {
      expect(down(name, 'typing')).toBe(false);
    }
    for (const name of ['Delete', 'ArrowLeft', 'Enter', '[', 'Shift+H', '0']) {
      expect(down(name, 'control')).toBe(false);
    }
    expect(down('Mod+d', 'control')).toBe(true);
    expect(editor.doc.objects).toHaveLength(3);
  });

  it('work on a keyboard that writes no Latin letters', () => {
    const cyrillic = (name: string, code: string) => down(name, 'sheet', { code });
    expect(cyrillic('Mod+ы', 'KeyS')).toBe(true);
    expect(cyrillic('Mod+щ', 'KeyO')).toBe(true);
    expect(cyrillic('Mod+Shift+У', 'KeyE')).toBe(true);
    for (const done of [host.save, host.open, host.export]) expect(done).toHaveBeenCalledOnce();
    previewing = true;
    expect(cyrillic('з', 'KeyP')).toBe(true);
    expect(host.toggle).toHaveBeenCalledWith('preview');
  });

  it('hold down only what makes sense to repeat', () => {
    editor.select(['a']);
    down('Mod+d');
    expect(down('Mod+d', 'sheet', { repeat: true })).toBe(true);
    expect(editor.doc.objects).toHaveLength(3);
    down('Mod+d');
    down('Mod+z');
    down('Mod+z', 'sheet', { repeat: true });
    expect(editor.doc.objects).toHaveLength(2);
    down('Mod+s');
    down('Mod+s', 'sheet', { repeat: true });
    expect(host.save).toHaveBeenCalledOnce();
  });

  it('go into one object with Enter, and out again one step at a time with Escape', () => {
    editor.select(['a', 'b']);
    expect(down('Enter')).toBe(false);
    runKey(editor, press('Mod+g'));
    const [group] = editor.view.selection as [string];
    down('Enter');
    expect(host.enter).toHaveBeenCalledWith(group);
    editor.select(['a'], group);
    down('Escape');
    expect(editor.view).toMatchObject({ selection: [group], inside: null });
    down('Escape');
    expect(editor.view.selection).toStrictEqual([]);
    expect(down('Escape')).toBe(false);
  });

  it('choose a tool by its letter, which is not taken from a shortcut', () => {
    for (const name of ['v', 't', 'l', 'Shift+R']) down(name);
    down('д', 'sheet', { code: 'KeyA' });
    expect(vi.mocked(host.tool).mock.calls.flat()).toStrictEqual(['select', 'text', 'line', 'art']);
    editor.select(['a']);
    down('Shift+H');
    expect(placeOf(editor, 'a').flipX).toBe(true);
    down('t', 'control');
    expect(host.tool).toHaveBeenCalledTimes(4);
  });

  it('add what the tool draws with Enter, once however long it is held', () => {
    host.place = vi.fn(() => true);
    editor.select(['a']);
    expect(down('Enter')).toBe(true);
    expect(down('Enter', 'sheet', { repeat: true })).toBe(true);
    expect(host.place).toHaveBeenCalledOnce();
    expect(host.enter).not.toHaveBeenCalled();
    expect(down('Enter', 'control')).toBe(false);
  });

  it('move the view with the arrows when nothing is selected', () => {
    host.pan = vi.fn(() => true);
    expect(down('ArrowLeft')).toBe(true);
    down('Shift+ArrowDown');
    const [[left], [down5]] = vi.mocked(host.pan).mock.calls as [
      [number, number],
      [number, number],
    ];
    expect(left).toBeLessThan(0);
    expect(down5).toBe(0);
    editor.select(['a']);
    down('ArrowRight');
    expect(host.pan).toHaveBeenCalledTimes(2);
    expect(placeOf(editor, 'a').x).toBe(21);
  });

  it('leave single characters alone when somebody wants that, but nothing else', () => {
    host.singles = () => false;
    editor.select(['a']);
    for (const name of ['t', 'p', '0', '[', '?', 'Shift+H', 'Shift+R']) {
      expect(down(name), name).toBe(false);
    }
    expect(host.tool).not.toHaveBeenCalled();
    expect(host.toggle).not.toHaveBeenCalled();
    for (const name of ['ArrowRight', 'Mod+d', 'Delete', ' ']) expect(down(name), name).toBe(true);
  });

  it('play and stop with a tap on the space bar, once however long it repeats', () => {
    expect(down(' ')).toBe(true);
    expect(down(' ', 'sheet', { repeat: true })).toBe(true);
    expect(host.play).not.toHaveBeenCalled();
    keys.up(' ');
    keys.up(' ');
    expect(host.play).toHaveBeenCalledOnce();
    expect(vi.mocked(host.glide).mock.calls).toStrictEqual([[true], [false]]);
    previewing = true;
    down(' ');
    keys.up(' ');
    expect(host.play).toHaveBeenCalledTimes(2);
  });

  it('do not play when the space bar was held to move the view, or was let go elsewhere', () => {
    down(' ');
    moves += 3;
    keys.up(' ');
    down(' ');
    keys.release();
    keys.up(' ');
    expect(host.play).not.toHaveBeenCalled();
    expect(vi.mocked(host.glide).mock.calls).toStrictEqual([[true], [false], [true], [false]]);
  });

  it('leave the space bar to buttons and to whoever types', () => {
    for (const focus of ['control', 'typing'] as const) expect(down(' ', focus)).toBe(false);
    expect(down('Mod+ ')).toBe(false);
    keys.up(' ');
    expect(host.play).not.toHaveBeenCalled();
    expect(host.glide).not.toHaveBeenCalled();
  });

  it('show and hide what helps', () => {
    for (const name of ['Shift+R', 'Shift+G', 'Shift+S', 'p', 'Shift+L', 'Shift+I', 'Shift+F']) {
      down(name);
    }
    expect(vi.mocked(host.toggle).mock.calls).toStrictEqual([
      ['rulers'],
      ['guides'],
      ['snap'],
      ['preview'],
      ['layers'],
      ['settings'],
      ['full'],
    ]);
    down('Shift+R', 'sheet', { repeat: true });
    down('Shift+R', 'control');
    expect(host.toggle).toHaveBeenCalledTimes(7);
  });

  it('change nothing in a preview but its size, and leave it', () => {
    editor.select(['a']);
    const before = editor.doc;
    previewing = true;
    for (const name of ['Delete', 'ArrowLeft', 'Mod+d', 'Shift+H', 't', 'Enter', 'Mod+x']) {
      expect(down(name), name).toBe(false);
    }
    expect(editor.doc).toBe(before);
    expect(host.tool).not.toHaveBeenCalled();
    expect([down('+'), down('0', 'control'), down('Escape', 'control')]).toEqual([
      true,
      true,
      true,
    ]);
    expect(vi.mocked(host.toggle).mock.calls).toStrictEqual([['preview']]);
  });

  it('open, save, export and zoom', () => {
    for (const name of ['Mod+o', 'Mod+s', 'Mod+Shift+E', '0', '1', '-']) down(name);
    down('+');
    expect(host.open).toHaveBeenCalledOnce();
    expect(host.export).toHaveBeenCalledOnce();
    expect(host.fit).toHaveBeenCalledOnce();
    expect(host.zoomTo).toHaveBeenCalledWith(1);
    expect(vi.mocked(host.zoomBy).mock.calls).toStrictEqual([[-1], [1]]);
  });
});

describe('the pointer', () => {
  let editor: Editor;
  let host: HandHost;
  let hand: Hand;
  let camera: Camera;
  let tool: Tool;
  let rulers = 0;
  let time = 0;
  beforeEach(() => {
    [camera, tool, rulers] = [{ scale: 2, x: 10, y: 10 }, 'select', 0];
    editor = new Editor(plain(box('a', 30, 30), box('b', 100, 100)), resources());
    host = {
      ...{ editor, camera: () => camera, tool: () => tool, snapTo: () => null },
      setCamera: (next) => {
        camera = next;
      },
      ...{ draw: vi.fn(), mark: vi.fn(), cursor: vi.fn(), enter: vi.fn() },
      length: (mm) => String(Math.round(mm)),
      ...{ rulers: () => rulers, guides: () => true, guiding: vi.fn() },
    };
    hand = new Hand(host);
  });
  /** A pointer at a place on the page. */
  const on = (x: number, y: number, more: Partial<Touch> = {}): Touch => ({
    ...{ id: 1, kind: 'mouse', button: 0, shift: false, alt: false, command: false },
    ...{ x: x * camera.scale + camera.x, y: y * camera.scale + camera.y },
    ...more,
  });
  const click = (x: number, y: number, more?: Partial<Touch>) => {
    time += 1000;
    hand.down(on(x, y, more), time);
    hand.up(on(x, y, more));
  };
  const drag = (from: [number, number], to: [number, number], more?: Partial<Touch>) => {
    time += 1000;
    hand.down(on(...from, more), time);
    const half = on((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, more);
    hand.move(half);
    hand.move(on(...to, more));
    hand.up(on(...to, more));
  };

  const guides = () => [editor.doc.guides.across, editor.doc.guides.down];

  it('pulls guides out of the rulers, moves them, and drops them back in', () => {
    rulers = 20;
    // The left ruler gives upright guides, the top one level guides.
    drag([0, 60], [70.04, 90]);
    drag([60, 0], [90, 41.26]);
    expect(guides()).toEqual([[70], [41.3]]);
    expect(host.guiding).toHaveBeenCalledTimes(2);
    drag([70, 150], [55.31, 10], { shift: true });
    expect(guides()).toEqual([[55], [41.3]]);
    expect(editor.view.steps.undo).toBe('Move guide');
    drag([55, 150], [1, 150]);
    expect(guides()).toEqual([[], [41.3]]);
    editor.undo();
    expect(guides()).toEqual([[55], [41.3]]);
    // One that never left the ruler leaves no step behind.
    const steps = editor.view.steps.undo;
    drag([0, 60], [2, 90]);
    expect(guides()).toEqual([[55], [41.3]]);
    expect(editor.view.steps.undo).toBe(steps);
    expect(editor.view.selection).toEqual([]);
  });

  it('lines guides up with objects, and leaves a selected object in front of them', () => {
    host.snapTo = () => ({ sheet: true, guides: true, grid: true, objects: true });
    editor.edit('Guide', (doc) => addGuide(doc, 'x', 70));
    drag([70, 150], [39.2, 150]);
    // The right edge of a.
    expect(guides()[0]).toEqual([40]);
    drag([70, 150], [39.2, 150], { command: true });
    editor.select(['a']);
    // Between two handles, which come first.
    drag([39.5, 25], [49.5, 25], { command: true });
    expect(guides()[0]).toEqual([40]);
    expect(placeOf(editor, 'a').x).toBeCloseTo(40, 6);
  });

  it('gives up a guide with Escape', () => {
    rulers = 20;
    time += 1000;
    hand.down(on(0, 60), time);
    hand.move(on(50, 60));
    expect(guides()[0]).toHaveLength(1);
    hand.cancel();
    expect(guides()[0]).toHaveLength(0);
    expect(editor.view.steps.undo).toBeNull();
  });

  it('selects with a click, adds with Shift, and lets go beside everything', () => {
    click(30, 30);
    expect(editor.view.selection).toStrictEqual(['a']);
    click(100, 100, { shift: true });
    expect(editor.view.selection).toStrictEqual(['a', 'b']);
    click(30, 30, { shift: true });
    expect(editor.view.selection).toStrictEqual(['b']);
    click(150, 40);
    expect(editor.view.selection).toStrictEqual([]);
    expect(editor.view.steps.undo).toBeNull();
  });

  it('moves with a drag, and a click that trembles moves nothing', () => {
    drag([30, 30], [30.9, 30]);
    expect(placeOf(editor, 'a').x).toBe(30);
    drag([30, 30], [45, 50]);
    expect(placeOf(editor, 'a')).toMatchObject({ x: 45, y: 50 });
    editor.undo();
    expect(placeOf(editor, 'a')).toMatchObject({ x: 30, y: 30 });
    expect(editor.view.steps.undo).toBeNull();
  });

  it('keeps to one direction with Shift, once something is selected', () => {
    click(30, 30);
    time += 1000;
    hand.down(on(30, 30), time);
    hand.move(on(50, 34, { shift: true }));
    hand.up(on(50, 34, { shift: true }));
    expect(placeOf(editor, 'a')).toMatchObject({ x: 50, y: 30 });
  });

  it('drags a copy with Alt, and Escape takes it away again', () => {
    drag([30, 30], [60, 60], { alt: true });
    expect(editor.doc.objects).toHaveLength(3);
    expect(placeOf(editor, 'a')).toMatchObject({ x: 30, y: 30 });
    const [copy] = editor.view.selection as [string];
    expect(placeOf(editor, copy)).toMatchObject({ x: 60, y: 60 });
    editor.undo();
    editor.select([]);
    time += 1000;
    hand.down(on(30, 30, { alt: true }), time);
    hand.move(on(60, 60, { alt: true }));
    hand.cancel();
    expect(ids(editor)).toStrictEqual(['a', 'b']);
    expect(editor.view.selection).toStrictEqual(['a']);
  });

  it('resizes by a corner, from the middle with Alt, in proportion with Shift', () => {
    click(30, 30);
    drag([40, 40], [50, 45]);
    expect(placeOf(editor, 'a')).toMatchObject({ x: 35, y: 32.5, width: 30, height: 25 });
    editor.undo();
    drag([40, 40], [45, 45], { alt: true });
    expect(placeOf(editor, 'a')).toMatchObject({ x: 30, y: 30, width: 30, height: 30 });
    editor.undo();
    drag([40, 40], [60, 40], { shift: true });
    const { width, height } = placeOf(editor, 'a');
    expect(width).toBeCloseTo(height, 9);
    expect(width).toBeGreaterThan(20);
  });

  it('turns by the handle above, in steps with Shift', () => {
    click(30, 30);
    // The handle is 24 pixels, 12 mm here, above the box.
    drag([30, 8], [52, 30]);
    expect(placeOf(editor, 'a').turn).toBeCloseTo(90, 6);
    editor.undo();
    drag([30, 8], [40, 10], { shift: true });
    expect(placeOf(editor, 'a').turn % 15).toBeCloseTo(0, 6);
  });

  it('selects everything a rectangle touches, and a mere click there nothing', () => {
    drag([5, 5], [95, 95]);
    expect(editor.view.selection).toStrictEqual(['a', 'b']);
    drag([5, 5], [25, 25]);
    expect(editor.view.selection).toStrictEqual(['a']);
  });

  it('goes into what is clicked twice, and says what was under the pointer', () => {
    editor.select(['a', 'b']);
    runKey(editor, press('Mod+g'));
    const [group] = editor.view.selection as [string];
    time += 1000;
    for (const later of [0, 200]) {
      hand.down(on(100, 100), time + later);
      hand.up(on(100, 100));
    }
    expect(host.enter).toHaveBeenCalledExactlyOnceWith(group, 'b');
  });

  it('still drags when the second press comes at once', () => {
    const finger = { kind: 'touch' };
    for (const more of [finger, {}]) {
      time += 1000;
      hand.down(on(100, 100, more), time);
      hand.up(on(100, 100, more));
      hand.down(on(100, 100, more), time + 150);
      hand.move(on(120, 100, more));
      hand.up(on(120, 100, more));
      expect(placeOf(editor, 'b').x).toBe(120);
      editor.undo();
    }
    expect(host.enter).not.toHaveBeenCalled();
  });

  it('draws with a tool, and says where a click was', () => {
    tool = 'rect';
    drag([10, 10], [30, 50]);
    expect(host.draw).toHaveBeenLastCalledWith('rect', { x: 10, y: 10 }, { x: 30, y: 50 });
    click(20, 20);
    expect(host.draw).toHaveBeenLastCalledWith('rect', { x: 20, y: 20 }, { x: 20, y: 20 });
  });

  it('moves the view with one finger, and an object only once it is selected', () => {
    const finger = { kind: 'touch' };
    drag([30, 30], [60, 60], finger);
    expect(placeOf(editor, 'a').x).toBe(30);
    expect(camera).not.toMatchObject({ x: 10 });
    click(30, 30, finger);
    expect(editor.view.selection).toStrictEqual(['a']);
    const before = { ...camera };
    drag([30, 30], [60, 60], finger);
    expect(camera).toStrictEqual(before);
    expect(placeOf(editor, 'a').x).toBe(60);
  });

  it('takes a second finger as a pinch, and drops what the first one began', () => {
    editor.select(['a']);
    const finger = (id: number, x: number, y: number): Touch => ({
      ...{ id, x, y, kind: 'touch', button: 0, shift: false, alt: false, command: false },
    });
    hand.down(finger(1, 70, 70), 0);
    hand.move(finger(1, 100, 70));
    expect(placeOf(editor, 'a').x).not.toBe(30);
    hand.down(finger(2, 200, 70), 50);
    expect(placeOf(editor, 'a').x).toBe(30);
    expect(editor.view.steps.undo).toBeNull();
    hand.move(finger(2, 300, 70));
    expect(camera.scale).toBeCloseTo(4, 9);
    // What was between the fingers still is.
    expect((200 - camera.x) / camera.scale).toBeCloseTo((150 - 10) / 2, 9);
    hand.up(finger(2, 300, 70));
    hand.move(finger(1, 0, 0));
    hand.up(finger(1, 0, 0));
    expect(hand.busy).toBe(false);
    expect(placeOf(editor, 'a').x).toBe(30);
  });
});

describe('words', () => {
  it('that show a detail change the detail, for everything that shows it', () => {
    const doc = sheet();
    const title = doc.objects.find(({ role }) => role === 'title') as DocObject;
    expect(wordsOf(doc, title.id)).toStrictEqual({ value: 'Ballast', field: 'title' });
    const next = write(doc, title.id, 'Night bus');
    expect(next.details.title).toBe('Night bus');
    expect(next.objects).toBe(doc.objects);
    expect(write(next, title.id, 'Night bus')).toBe(next);
  });

  it('of its own stay in the text, which stays in the layout', () => {
    const doc = sheet();
    const fact = doc.objects.find((o) => o.kind === 'text' && o.role === 'fact' && o.auto);
    const { id } = fact as DocObject;
    const next = write(doc, id, 'Side A');
    expect(tree.find(next, id)).toMatchObject({ text: 'Side A', auto: true });
    expect(wordsOf(doc, 'nothing')).toBeNull();
  });
});

describe('a file', () => {
  it('comes in sizes that suit the sheet, and none too large to draw', () => {
    const { scene } = evaluate(sheet(), resources());
    const print = pngChoices(scene, 'mm', false);
    const long = Math.max(scene.width, scene.height);
    expect(print[1]?.longest).toBe(Math.round((long / 25.4) * 300));
    expect(pngChoices({ ...scene, bleed: 3 }, 'mm', true)[0]?.longest).toBe(
      Math.round(((long + 6) / 25.4) * 150),
    );
    const poster = pngChoices({ ...scene, width: 841, height: 1189 }, 'mm', false);
    expect(poster.map(({ longest }) => longest)).toStrictEqual([7022, 12_000]);
    const square = { ...scene, width: 285.75, height: 285.75 };
    expect(pngChoices(square, 'px', false).map(({ width }) => width)).toStrictEqual([
      1080, 2160, 4320,
    ]);
  });

  it('is named after the sheet', () => {
    expect(stemOf({ ...sheet(), name: 'Été / 2026' })).toBe('ete-2026');
    expect(stemOf({ ...sheet(), name: '', details: {} })).toBe('soundprint');
  });
});

describe('an export', () => {
  type State = 'ready' | 'loading' | 'failed' | 'idle' | 'unknown';

  /** Fonts and artwork that arrive when a test says so. With `late`, only that font is waited for. */
  function made(
    doc: Doc,
    sound: (id: string) => Promise<Sound | null> | null = () => null,
    late?: string,
  ) {
    const isLate = ({ font }: { font: string }) => late === undefined || font === late;
    const none: Typefaces = {
      ...faces,
      cuts: (style) => (isLate(style) ? [] : faces.cuts(style)),
    };
    let state: State = 'idle';
    let tell = () => {};
    const waiting: (() => void)[] = [];
    const library = {
      get faces() {
        return state === 'ready' ? faces : none;
      },
      state: (style: { font: string }) => (isLate(style) ? state : 'ready'),
      lost: (style: { font: string }) => isLate(style) && state === 'failed',
      subscribe: (listener: () => void) => {
        tell = listener;
        return () => {};
      },
      load: () => {
        if (state === 'ready' || state === 'failed') return Promise.resolve();
        state = 'loading';
        return new Promise<void>((resolve) => {
          waiting.push(resolve);
        });
      },
      retry: vi.fn(() => {
        if (state === 'failed') state = 'idle';
      }),
    };
    const drawn = new Set<string>();
    const failed = new Set<string>();
    const sampled: string[] = [];
    let wanted: ArtWanted[] = [];
    let changed = () => {};
    const art = {
      get: (key: string) => (drawn.has(key) ? [] : undefined),
      earlier: () => undefined,
      failed: (key: string) => failed.has(key),
      broken: false,
      want: (list: Iterable<ArtWanted>) => {
        wanted = [...list];
      },
      addSound: vi.fn(),
      forgetSound: vi.fn(),
      sample: async ({ key }: ArtWanted) => {
        sampled.push(key);
        if (refusing) throw new Error('not drawn');
        drawn.add(key);
        return [];
      },
    };
    let refusing = false;
    const refuse = () => {
      refusing = true;
    };
    const session = new Session(doc, {
      library: library as unknown as FontLibrary,
      art: (listener) => {
        changed = listener;
        return art as unknown as ArtStore;
      },
      fetch: sound,
    });
    const settle = async (next: State) => {
      state = next;
      tell();
      for (const arrive of waiting.splice(0)) arrive();
      await new Promise((resolve) => setTimeout(resolve));
    };
    const draw = async (ok = true) => {
      for (const { key } of wanted) (ok ? drawn : failed).add(key);
      changed();
      await new Promise((resolve) => setTimeout(resolve));
    };
    return {
      session,
      art,
      settle,
      draw,
      refuse,
      library,
      wanted: () => wanted,
      samples: () => sampled,
    };
  }
  const map = (): SoundMap => demoMap('ballast');
  const ballast = async (): Promise<Sound> => ({ name: 'ballast', map: map() });
  const watch = (promise: Promise<unknown>) => {
    const seen = { state: 'waiting', error: null as unknown };
    promise.then(
      () => {
        seen.state = 'done';
      },
      (error) => {
        seen.state = 'failed';
        seen.error = error;
      },
    );
    return seen;
  };
  const tick = () => new Promise((resolve) => setTimeout(resolve));

  it('waits for the sound, the fonts, and the artwork in the frame the fonts leave it', async () => {
    const { session, settle, draw, wanted } = made(sheet(), ballast);
    const result = session.complete();
    const seen = watch(result);
    await tick();
    expect(seen.state).toBe('waiting');
    await draw();
    expect(seen.state).toBe('waiting');
    const early = wanted()[0]?.key;
    await settle('ready');
    // With real words the layout leaves the artwork another frame.
    expect(wanted()[0]?.key).not.toBe(early);
    expect(seen.state).toBe('waiting');
    await draw();
    expect(seen.state).toBe('done');
    const { doc, shown } = await result;
    expect(shown.missing).toHaveLength(0);
    expect(shown.notices.filter(({ kind }) => kind !== 'outside' && kind !== 'empty')).toHaveLength(
      0,
    );
    expect(doc).toBe(session.editor.doc);
  });

  it('holds what was changed while it waited', async () => {
    const { session, settle, draw } = made(sheet(), ballast);
    const result = session.complete();
    await settle('ready');
    session.editor.edit('Edit words', (doc) => write(doc, 'title', 'Later'));
    await draw();
    await draw();
    const { doc, shown } = await result;
    expect(doc.details.title).toBe('Later');
    expect(shown.scene).toStrictEqual(session.editor.shown.scene);
  });

  it('lets go of audio that no step of the document needs, and gets it again', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const file = new Blob(['audio']);
    const fetched = vi.fn(async (id: string) => ({
      name: id,
      map: map(),
      file,
      url: `blob:${id}`,
    }));
    const own = (id: string): Doc => ({ ...sheet(), sound: { id, name: id } });
    const { session } = made(own('s-1'), fetched);
    await tick();
    session.addSound('s-own', { name: 'own', map: map(), url: 'blob:s-own', file });
    session.editor.edit('Change sound', () => own('s-2'));
    await tick();
    session.forgetSounds();
    expect(session.sound('s-1')).not.toBeNull();
    session.editor.open(own('s-2'));
    session.forgetSounds();
    expect(session.sound('s-1')).toBeNull();
    expect(revoke.mock.calls).toEqual([['blob:s-1']]);
    // It is not kept yet, so nobody could bring it back.
    expect(session.sound('s-own')).not.toBeNull();
    // Once it is kept, it goes like the others.
    session.keptSounds(['s-own', 's-2']);
    session.forgetSounds();
    expect(session.sound('s-own')).toBeNull();
    expect(session.sound('s-2')).not.toBeNull();
    session.editor.open(own('s-1'));
    await tick();
    expect(session.sound('s-1')?.url).toBe('blob:s-1');
    expect(fetched.mock.calls).toEqual([['s-1'], ['s-2'], ['s-1']]);
    revoke.mockRestore();
  });

  it('tells what is on its way from what will never come', async () => {
    const { session, settle, draw, art } = made(sheet(), ballast);
    expect(session.busy).toBe(true);
    await settle('ready');
    expect([session.busy, session.trouble]).toEqual([true, null]);
    await draw(false);
    expect(session.busy).toBe(false);
    expect(session.trouble?.text).toContain('could not be drawn');
    art.broken = true;
    expect(session.trouble?.text).toContain('did not load');

    const fine = made(sheet(), ballast);
    await fine.settle('ready');
    await fine.draw();
    expect([fine.session.busy, fine.session.trouble]).toEqual([false, null]);

    const wordless = made(sheet(), ballast);
    await tick();
    await wordless.settle('failed');
    await wordless.draw();
    expect(wordless.session.busy).toBe(false);
    expect(wordless.session.trouble).toMatchObject({ again: true });
  });

  it('says why it cannot be made instead of waiting for ever', async () => {
    const silent = made(sheet());
    const without = watch(silent.session.complete());
    await silent.settle('ready');
    expect(without.error).toBeInstanceOf(NotReadyError);
    expect(String(without.error)).toContain('no sound');

    const gone = made(sheet(), () => Promise.reject(new Error('gone')));
    const lost = watch(gone.session.complete());
    await gone.settle('ready');
    expect(String(lost.error)).toContain('no sound');

    const broken = made(sheet(), ballast);
    const undrawn = watch(broken.session.complete());
    await broken.settle('ready');
    await broken.draw(false);
    expect(String(undrawn.error)).toContain('could not be drawn');

    const mute = made(sheet(), ballast);
    const unset = watch(mute.session.complete());
    await tick();
    await mute.settle('failed');
    expect(String(unset.error)).toContain('typeface');
  });

  it('waits for a title whose font comes last, which the layout leaves out until then', async () => {
    const title = sheet().objects.find(({ role }) => role === 'title') as TextObject;
    const { session, settle, draw } = made(sheet(), ballast, title.style.font);
    await tick();
    const result = session.complete();
    const seen = watch(result);
    const small = session.sample(sheet(), new AbortController().signal);
    const pictured = watch(small);
    await draw();
    await draw();
    expect(seen.state).toBe('waiting');
    expect(pictured.state).toBe('waiting');
    await settle('ready');
    await draw();
    expect(seen.state).toBe('done');
    const names = [(await result).shown, await small].map((shown) =>
      shown?.scene.nodes.some(({ id }) => id === title.id),
    );
    expect(names).toEqual([true, true]);
  });

  it('makes a small picture only once its fonts are there', async () => {
    const { session, settle, samples } = made(sheet(), ballast);
    await tick();
    const { signal } = new AbortController();
    const seen = watch(session.sample(sheet(), signal));
    await tick();
    // Drawn before the fonts, the artwork would have the wrong frame.
    expect(samples()).toHaveLength(0);
    await settle('ready');
    expect(seen.state).toBe('done');
    const shown = await session.sample(sheet(), signal);
    expect(
      shown?.notices.filter(({ kind }) => kind !== 'outside' && kind !== 'empty'),
    ).toHaveLength(0);
    expect(shown?.missing).toHaveLength(0);
    expect(samples()).toHaveLength(1);
  });

  it('makes no small picture without its font, or after it was given up', async () => {
    const { session, settle } = made(sheet(), ballast);
    const stop = new AbortController();
    const given = session.sample(sheet(), stop.signal);
    stop.abort();
    await settle('failed');
    expect(await given).toBeNull();
    const other = write(sheet(), 'title', 'Other');
    const strange = {
      ...other,
      objects: other.objects.map((object) =>
        object.kind === 'text' ? { ...object, style: { ...object.style, font: 'inter' } } : object,
      ),
    };
    const { signal } = new AbortController();
    expect(await session.sample(strange, signal)).toBeNull();
    // The sheet itself is shown with a stand-in, and so is a picture of it.
    expect(await session.sample(sheet(), signal)).not.toBeNull();
  });

  describe('with another document', () => {
    const signal = new AbortController().signal;
    /** The first sheet, drawn from a sound that the open one does not have. */
    const other = (id: string): Doc => ({ ...sheet(), sound: { id, name: `${id}.wav` } });

    it('gets its sounds, each only once', async () => {
      const get = vi.fn((id: string) =>
        id === 'gone' ? Promise.resolve(null) : Promise.resolve({ name: id, map: map() }),
      );
      const { session, settle } = made(sheet(), get);
      await settle('ready');
      const [one, two, file] = await Promise.all([
        session.sample(other('a'), signal),
        session.sample(other('a'), signal),
        session.completeOf(other('a'), signal),
      ]);
      for (const shown of [one, two, file]) {
        expect(
          shown?.notices.filter(({ kind }) => kind !== 'outside' && kind !== 'empty'),
        ).toHaveLength(0);
        expect(shown?.missing).toHaveLength(0);
      }
      await session.bring(['a', 'b', 'gone']);
      await session.bring(['a', 'b', 'gone']);
      expect(get.mock.calls.map(([id]) => id)).toEqual([sheet().sound?.id, 'a', 'b', 'gone']);
      expect(session.sound('b')?.name).toBe('b');
    });

    it('shows a picture without the sound, but makes no file of it', async () => {
      const { session, settle } = made(sheet(), (id) => (id === 'a' ? null : ballast()));
      await settle('ready');
      const shown = await session.sample(other('a'), signal);
      expect(shown?.notices.some(({ kind }) => kind === 'sound')).toBe(true);
      await expect(session.completeOf(other('a'), signal)).rejects.toThrow('no sound');
      const never = { ...sheet(), sound: null };
      await expect(session.completeOf(never, signal)).rejects.toThrow('no sound');
    });

    it('makes no file with a font, a picture or an artwork missing', async () => {
      const { session, settle, refuse } = made(sheet(), ballast);
      await settle('failed');
      // The open sheet is shown in the stand-in too, which is enough for a picture only.
      expect(await session.sample(sheet(), signal)).not.toBeNull();
      await expect(session.completeOf(sheet(), signal)).rejects.toThrow('typeface');
      await settle('ready');
      const image = newImage(sheet(), 'p-none', { width: 10, height: 10 });
      const pictured = { ...sheet(), objects: [...sheet().objects, image] };
      await expect(session.completeOf(pictured, signal)).rejects.toThrow('picture is missing');
      refuse();
      await expect(session.completeOf(other('b'), signal)).rejects.toThrow('could not be drawn');
      expect(await session.sample(other('c'), signal)).toBeNull();
      await expect(session.completeOf(sheet(), AbortSignal.abort())).rejects.toThrow(/abort/i);
    });
  });

  it('fetches a font again that failed before', async () => {
    const { session, settle, draw, library } = made(sheet(), ballast);
    await settle('failed');
    const seen = watch(session.complete());
    expect(library.retry).toHaveBeenCalled();
    await tick();
    await settle('ready');
    await draw();
    expect(seen.state).toBe('done');
  });

  it('can be called off', async () => {
    const { session, settle } = made(sheet(), ballast);
    const stop = new AbortController();
    const seen = watch(session.complete(stop.signal));
    await settle('ready');
    expect(seen.state).toBe('waiting');
    stop.abort(new Error('called off'));
    await tick();
    expect(String(seen.error)).toContain('called off');
  });
});

describe('rulers', () => {
  it('have numbers that are round and never crowded, at every zoom', () => {
    for (const halves of [false, true]) {
      for (let scale = 0.02; scale < 5000; scale *= 1.37) {
        const ticks = ticksOf(-300 / scale, 900 / scale, scale, halves);
        const long = ticks.filter((tick) => tick.long).map(({ at }) => at);
        expect(long.length, `${scale}`).toBeGreaterThan(halves && scale > 900 ? 0 : 3);
        for (const [i, at] of long.entries()) {
          expect(String(at).length).toBeLessThan(9);
          if (i > 0) expect((at - (long[i - 1] as number)) * scale).toBeGreaterThan(55.9);
        }
        for (const [i, { at }] of ticks.entries()) {
          if (i > 0) expect((at - (ticks[i - 1]?.at ?? 0)) * scale).toBeGreaterThan(4.9);
        }
        expect(ticks.some(({ at, long: big }) => at === 0 && big)).toBe(true);
      }
    }
    expect(ticksOf(0, 10, 0)).toEqual([]);
    expect(ticksOf(5, 5, 1)).toEqual([]);
  });
});

describe('guides', () => {
  it('are held to a number a document may have', () => {
    let doc = plain();
    for (let i = 0; i < MOST_GUIDES + 5; i++) doc = addGuide(doc, 'x', i);
    expect(doc.guides.across).toHaveLength(MOST_GUIDES);
    expect(readDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ ok: true, doc, notes: [] });
    expect(dropGuide(doc, 'x', 1).guides.across.slice(0, 2)).toEqual([0, 2]);
  });
});

describe('what a person sees while working', () => {
  it('is remembered, and nothing else is believed', () => {
    const start = readSights(null);
    expect(start).toMatchObject({ rulers: false, guides: true, snap: true });
    const changed = {
      ...{ ...start, rulers: true, snapTo: { ...start.snapTo, grid: false } },
      ...{ layers: false, dock: 'none', sizes: { ...start.sizes, upper: 0.5, under: 0.5 } },
    };
    expect(readSights(JSON.stringify(changed))).toEqual(changed);
    for (const odd of [
      ...['', '7', 'null', '[]', '{"rulers":"yes","snapTo":3,"more":true}'],
      '{"sizes":{"layers":232,"upper":9000,"settings":"wide","under":null},"dock":"kitchen","layers":0}',
    ]) {
      expect(readSights(odd)).toEqual(start);
    }
  });
});

describe('the room of the panels', () => {
  it('is what somebody chose, as long as the sheet keeps enough', () => {
    const wide = { width: 1440, height: 900 };
    const rooms = roomsFor('wide', wide, { ...SIZES, upper: 0.5, settings: 400 });
    expect([rooms.column.value, rooms.upper.value]).toEqual([400, 426]);
    for (const width of [900, 1024, 1280, 2560]) {
      const { column } = roomsFor('wide', { width, height: 700 }, { ...SIZES, settings: 520 });
      expect(width - column.value).toBeGreaterThanOrEqual(368);
    }
  });
  it('leaves something of both panels in a low window', () => {
    for (const height of [500, 600, 768, 1440]) {
      for (const share of [0.05, SIZES.upper, 0.5, 0.95]) {
        const { upper } = roomsFor('wide', { width: 900, height }, { ...SIZES, upper: share });
        expect(upper.value).toBeGreaterThanOrEqual(132);
        expect(height - 48 - upper.value).toBeGreaterThanOrEqual(200);
      }
    }
  });
  it('gives presets and layers what they need until somebody chose a height', () => {
    const wide = { width: 1440, height: 900 };
    const upper = (sizes: Partial<typeof SIZES>, need?: number) =>
      roomsFor('wide', wide, { ...SIZES, ...sizes }, need).upper.value;
    expect([upper({}, 310), upper({}, 900), upper({}), upper({}, 20)]).toEqual([
      310, 392, 392, 132,
    ]);
    // The presets end under a whole row, or in a picture where less than two rows fit.
    expect(presetsNeed(900)).toBe(93 + 2 * 148);
    expect(presetsNeed(1200)).toBe(93 + 2 * 148);
    expect(presetsNeed(1300)).toBe(93 + 3 * 148);
    expect(presetsNeed(700)).toBeCloseTo(0.46 * (700 - 48));
    expect(upper({ upper: 0.7 }, 310)).toBe(596);
  });
  it('is read again as it was chosen, however tall the window', () => {
    for (const height of [600, 950, 1080, 1440, 2160]) {
      const { min, max } = roomsFor('wide', { width: 1440, height }, SIZES).upper;
      for (const chosen of [min, max]) {
        const sizes = { ...SIZES, upper: chosen / (height - 48) };
        const read = readSights(JSON.stringify({ sizes })).sizes;
        expect(roomsFor('wide', { width: 1440, height }, read).upper.value).toBe(chosen);
      }
    }
  });
  it('is one panel on a small screen, as a share of the height or a width', () => {
    const phone = roomsFor('under', { width: 390, height: 844 }, SIZES).panel;
    expect(phone).toEqual({ value: 321, min: 120, max: 562 });
    const small = roomsFor('under', { width: 320, height: 500 }, { ...SIZES, under: 0.8 });
    expect(small.panel.value).toBe(218);
    const turned = roomsFor('beside', { width: 667, height: 375 }, { ...SIZES, beside: 480 });
    expect(turned.panel).toEqual({ value: 403, min: 240, max: 403 });
  });
});
