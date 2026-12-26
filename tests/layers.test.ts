import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Doc, DocObject, GroupObject, ShapeObject, TextObject } from '../src/doc/types.ts';
import { Editor } from '../src/editor/editor.ts';
import { rowsOf } from '../src/editor/rows.ts';
import { Layers } from '../src/studio/panels/Layers.tsx';
import { openingDoc } from '../src/studio/start.ts';

const box = (id: string): ShapeObject => ({
  ...{ kind: 'shape', id, name: id, shape: 'rect', opacity: 1, blend: 'normal' },
  place: { x: 30, y: 30, width: 20, height: 20, turn: 0, flipX: false, flipY: false },
  ...{ fill: 'ink1', stroke: 'none', strokeWidth: 0 },
});
const group = (id: string, ...children: DocObject[]): GroupObject => ({
  ...{ kind: 'group', id, name: id, children, opacity: 1, blend: 'normal' },
  place: { x: 0, y: 0, width: 0, height: 0, turn: 0, flipX: false, flipY: false },
});

function drawn(doc: Doc): string {
  const editor = new Editor(doc, {
    ...{ faces: { cuts: () => [] }, sound: () => null, art: () => undefined },
  });
  return renderToStaticMarkup(
    createElement(Layers, {
      ...{ editor, view: editor.view, several: false, open: true },
      ...{ onEnter: () => {}, onNeed: () => {} },
    }),
  );
}

/** Lists and items as brackets, with the names in them: what a screen reader counts and nests. */
function outline(doc: Doc): string {
  const parts = drawn(doc).matchAll(/<(\/?)(ul|li)\b[^>]*>|class="layer-name"[^>]*>([^<]*)</g);
  return [...parts]
    .map(([, end, tag, name]) => name ?? (tag === 'ul' ? (end ? ']' : '[') : end ? ')' : '('))
    .join('');
}

describe('the list of layers', () => {
  const doc = (...objects: DocObject[]): Doc => ({ ...openingDoc(), layout: null, objects });

  it('has a list inside the item of a group, front to back', () => {
    const nested = doc(box('a'), group('g', box('b'), group('h', box('c'), box('d'))), box('e'));
    expect(outline(nested)).toBe('[(e)(g[(h[(d)(c)])(b)])(a)]');
  });

  it('has the names in the order in which the keys go through them', () => {
    const nested = doc(group('g', box('a'), group('h', box('b'))), group('i', box('c')), box('d'));
    const names = rowsOf(nested, new Set()).map(({ object }) => object.id);
    expect(outline(nested).replaceAll(/[^a-z]/g, '')).toBe(names.join(''));
  });

  it('ends with the sheet, which is no layer', () => {
    const html = drawn({ ...openingDoc(), layout: null, objects: [box('a')] });
    const [list, after] = html.split('</ul>') as [string, string];
    expect(list).not.toContain('layer-sheet');
    expect(after).toMatch(/class="layer-sheet" aria-pressed="true"/);
    expect(after).toContain('16 × 20 in');
    expect(drawn({ ...openingDoc(), layout: null, objects: [] })).toContain('layer-sheet');
  });

  it('says what a text shows, unless its name does', () => {
    const text = (id: string, words: string): DocObject => ({
      ...(openingDoc().objects.find(({ kind }) => kind === 'text') as TextObject),
      ...{ id, text: words, name: id },
    });
    const objects = [text('Peak -3', 'Peak {peak}'), text('Head', '{title}'), text('x', 'Own')];
    const html = drawn({ ...openingDoc(), layout: null, objects });
    const roles = [...html.matchAll(/class="layer-role" aria-hidden="true">([^<]*)</g)];
    expect(roles.map(([, role]) => role)).toEqual(['Title']);
    expect(html).toMatch(/data-rank="lead"/);
    expect(html).toMatch(/data-rank="small"/);
  });

  it('makes no list for what is not a group', () => {
    expect(outline(doc(box('a'), box('b')))).toBe('[(b)(a)]');
  });
});
