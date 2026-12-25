import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fromClassic } from '../src/doc/classic.ts';
import type { ShapeObject } from '../src/doc/types.ts';
import { Editor } from '../src/editor/editor.ts';
import * as tree from '../src/editor/tree.ts';
import { codeOf } from '../src/studio/ColourField.tsx';
import { type Hearing, type Moment, momentOf, spoken } from '../src/studio/spoken.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { PRESETS } from '../src/v1/presets.ts';
import { openingSettings } from '../src/v1/settings.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});

const box = (id: string, x: number): ShapeObject => ({
  ...{ kind: 'shape', id, shape: 'rect', opacity: 1, blend: 'normal' },
  place: { x, y: 30, width: 20, height: 20, turn: 0, flipX: false, flipY: false },
  ...{ fill: 'ink1', stroke: 'none', strokeWidth: 0 },
});

describe('what is read out', () => {
  let editor: Editor;
  let before: Moment;
  beforeEach(() => {
    const doc = fromClassic(
      openingSettings({ title: 'Ballast', artist: 'Someone', note: '' }, PRESETS[0]?.id ?? ''),
      { id: 'ballast', name: 'ballast.wav' },
    );
    editor = new Editor(
      { ...doc, layout: null, objects: [box('a', 20), box('b', 60)] },
      { faces, sound: () => demoMap('ballast'), art: () => [] },
    );
    before = momentOf(editor);
  });
  const say = (hears: Partial<Hearing> = {}) => {
    const now = momentOf(editor);
    const length = (mm: number) => `${Math.round(mm)} mm`;
    const all = { steps: true, selection: true, ...hears };
    const words = spoken(before, now, editor.view, length, all);
    before = now;
    return words;
  };
  const move = () =>
    editor.edit('Move', (doc) =>
      tree.update(doc, ['a'], (o) => ({ ...o, place: { ...o.place, x: o.place.x + 5 } })),
    );

  it('is nothing as long as nothing changes', () => {
    expect(say()).toBe('');
  });

  it('is what was selected, except in the list, which says it itself', () => {
    editor.select(['a']);
    expect(say()).toBe('Rectangle selected.');
    editor.select(['a', 'b']);
    expect(say()).toBe('2 objects selected.');
    editor.select([]);
    expect(say()).toBe('Nothing selected.');
    editor.select(['b']);
    expect(say({ selection: false })).toBe('');
  });

  // Of its edges, while `place` has the middle.
  it('is what was done, and where something is after it was moved', () => {
    editor.select(['a']);
    say();
    move();
    expect(say()).toBe('Move. Left 15 mm, top 20 mm.');
    move();
    expect(say({ steps: false })).toBe('');
  });

  it('is what was undone and redone, wherever the focus is', () => {
    move();
    say();
    editor.undo();
    expect(say({ steps: false, selection: false })).toBe('Undone: Move.');
    editor.redo();
    expect(say({ steps: false, selection: false })).toBe('Redone: Move.');
    editor.redo();
    expect(say()).toBe('');
  });
});

describe('the code of a colour', () => {
  it('is taken with or without its sign, short or long', () => {
    expect(['#A1B2C3', ' a1b2c3', '#abc', 'ABC'].map(codeOf)).toEqual([
      ...['#a1b2c3', '#a1b2c3', '#aabbcc', '#aabbcc'],
    ]);
  });

  it('is not guessed', () => {
    expect(['', '#', 'red', '12', '#12345', '#12345g', '#1234567'].map(codeOf)).toEqual(
      Array(7).fill(null),
    );
  });
});
