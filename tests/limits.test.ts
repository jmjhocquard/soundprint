import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { alike } from '../src/audio/soundmap.ts';
import { fillIn } from '../src/doc/fields.ts';
import { LIMITS, readDoc } from '../src/doc/read.ts';
import type { Doc, DocObject } from '../src/doc/types.ts';
import { Editor } from '../src/editor/editor.ts';
import { newShape } from '../src/editor/make.ts';
import { readPalettes } from '../src/editor/palettes.ts';
import { unpackFont } from '../src/fonts/container.ts';
import { pixelsIn } from '../src/output/pixels.ts';
import { dashOf } from '../src/output/trace.ts';
import { readPath, textOutline } from '../src/scene/outline.ts';
import { newId, Store } from '../src/storage/store.ts';
import { openingDoc } from '../src/studio/start.ts';
import { FontError } from '../src/text/engine.ts';
import type { TextBlock } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';

const empty = (): Doc => ({ ...openingDoc(), layout: null, objects: [] });
const editorOf = (doc: Doc) =>
  new Editor(doc, { faces: { cuts: () => [] }, sound: () => null, art: () => undefined });
const shapes = (count: number, name = 's'): DocObject[] => {
  const one = newShape(empty(), 'rect', {
    ...{ x: 1, y: 1, width: 5, height: 5 },
    ...{ turn: 0, flipX: false, flipY: false },
  });
  return Array.from({ length: count }, (_, i) => ({ ...one, id: `${name}${i}` }));
};
const nested = (depth: number): DocObject => {
  const [one] = shapes(1, 'deep') as [DocObject];
  if (depth === 0) return one;
  const { place, opacity, blend } = one;
  const children = [nested(depth - 1)];
  return { kind: 'group', id: `g${depth}`, name: 'Group', place, opacity, blend, children };
};

describe('what a sheet can hold', () => {
  it('is never more than what can be read back', () => {
    const editor = editorOf({ ...empty(), objects: shapes(LIMITS.objects - 1) });
    const refused = vi.fn();
    editor.onRefusal(refused);
    const add = (objects: DocObject[]) => {
      const { doc } = editor;
      editor.put('Add', {
        doc: { ...doc, objects: [...doc.objects, ...objects] },
        ids: objects.map(({ id }) => id),
      });
    };
    add(shapes(1, 'last'));
    expect(refused).not.toHaveBeenCalled();
    expect(editor.view.selection).toEqual(['last0']);
    add(shapes(1, 'more'));
    expect(refused).toHaveBeenCalledTimes(1);
    expect(editor.view.selection).toEqual(['last0']);
    expect(editor.doc.objects).toHaveLength(LIMITS.objects);
    // Whoever makes an edit is told too, and one that changes nothing is not refused.
    const full = editor.doc;
    const over = [...full.objects, ...shapes(1, 'over')];
    expect(editor.edit('Add', (doc) => ({ ...doc, objects: over }))).toBe(false);
    expect(editor.edit('Nothing', (doc) => ({ ...doc }))).toBe(true);
    expect(editor.doc).toBe(full);
    const back = readDoc(JSON.parse(JSON.stringify(editor.doc)));
    expect(back.ok && back.doc.objects).toHaveLength(LIMITS.objects);
  });

  it('is counted through groups, and in how deep they go', () => {
    const editor = editorOf(empty());
    const refused = vi.fn();
    editor.onRefusal(refused);
    editor.edit('Deep', (doc) => ({ ...doc, objects: [nested(LIMITS.depth)] }));
    expect(refused).not.toHaveBeenCalled();
    const back = readDoc(JSON.parse(JSON.stringify(editor.doc)));
    expect(back.ok && back.doc.objects).toEqual(editor.doc.objects);
    editor.edit('Deeper', (doc) => ({ ...doc, objects: [nested(LIMITS.depth + 1)] }));
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('can be made less when it is too much already', () => {
    const editor = editorOf({ ...empty(), objects: shapes(LIMITS.objects + 50) });
    const refused = vi.fn();
    editor.onRefusal(refused);
    editor.edit('Less', (doc) => ({ ...doc, objects: doc.objects.slice(10) }));
    editor.edit('Rename', (doc) => ({ ...doc, name: 'Other' }));
    expect(refused).not.toHaveBeenCalled();
    expect(editor.doc.objects).toHaveLength(LIMITS.objects + 40);
  });
});

describe('files from elsewhere', () => {
  const bytesOf = (length: number, parts: [at: number, bytes: number[] | string][]) => {
    const out = new Uint8Array(length);
    for (const [at, part] of parts) {
      out.set(typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : part, at);
    }
    return out;
  };
  it.each<[string, Uint8Array]>([
    [
      'PNG',
      bytesOf(40, [
        [0, [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]],
        [12, 'IHDR'],
        [16, [0, 0, 1, 44, 0, 0, 0, 200]],
      ]),
    ],
    [
      'JPEG',
      bytesOf(40, [
        [0, [0xff, 0xd8, 0xff, 0xe0, 0, 6, 1, 2, 3, 4]],
        [10, [0xff, 0xff, 0xc2, 0, 17, 8, 0, 200, 1, 44, 3]],
      ]),
    ],
    [
      'GIF',
      bytesOf(20, [
        [0, 'GIF89a'],
        [6, [44, 1, 200, 0]],
      ]),
    ],
    [
      'WebP with more in it',
      bytesOf(40, [
        [0, 'RIFF'],
        [8, 'WEBPVP8X'],
        [24, [43, 1, 0, 199, 0, 0]],
      ]),
    ],
    [
      'plain WebP',
      bytesOf(40, [
        [0, 'RIFF'],
        [8, 'WEBPVP8 '],
        [26, [44, 1, 200, 0]],
      ]),
    ],
    [
      'WebP without loss',
      bytesOf(40, [
        [0, 'RIFF'],
        [8, 'WEBPVP8L'],
        [20, [0x2f, 299 & 0xff, (299 >> 8) | ((199 & 3) << 6), 199 >> 2, 0]],
      ]),
    ],
    [
      'BMP',
      bytesOf(60, [
        [0, 'BM'],
        [14, [40, 0, 0, 0]],
        [18, [44, 1, 0, 0, 0x38, 0xff, 0xff, 0xff]],
      ]),
    ],
    [
      'AVIF',
      bytesOf(80, [
        [4, 'ftypavif'],
        [30, 'ispe'],
        [38, [0, 0, 1, 44, 0, 0, 0, 200]],
      ]),
    ],
  ])('say how large their picture is: %s', (_, bytes) => {
    expect(pixelsIn(bytes)).toEqual({ width: 300, height: 200 });
    // Cut off anywhere, it is unknown or the same, and never an error.
    for (let length = 0; length < bytes.length; length++) {
      const size = pixelsIn(bytes.slice(0, length));
      if (size) expect(size).toEqual({ width: 300, height: 200 });
    }
  });

  it('do not hold up the page with an endless palette', () => {
    const before = performance.now();
    expect(readPalettes(`GIMP Palette${'\n'.repeat(1_900_000)}`)).toEqual([]);
    expect(performance.now() - before).toBeLessThan(2000);
  });

  it('have no numbers in their paths that a PDF cannot write', () => {
    expect(readPath('M0 0L1000 1000')).toHaveLength(6);
    expect(readPath('M0 0L1e308 1')).toBeNull();
    expect(readPath('M0 0L1e7 1')).toBeNull();
  });

  it('are refused as fonts when they are too short', async () => {
    const short = new Uint8Array(16);
    short.set([0x77, 0x4f, 0x46, 0x32]);
    await expect(unpackFont(short.buffer)).rejects.toThrow(FontError);
  });
});

describe('text on a long drawn line', () => {
  it('works the line out once for all of its rows', () => {
    let path = 'M0 0';
    for (let i = 0; path.length < 190_000; i++) {
      path += `Q${i % 9} ${(i * 7) % 9} ${i % 8} ${(i * 3) % 7}`;
    }
    const cut = { upem: 1000, outline: () => [0, 0, 0, 1, 500, 0, 1, 500, 700, 4] };
    const line = { text: 'a', x: 0, width: 3, glyphs: [{ cut, id: 1, x: 0, y: 0, advance: 0.6 }] };
    const block = {
      ...{ size: 5, width: 3, height: 5, depth: 0, overflows: false, missing: '', rtl: false },
      lines: Array.from({ length: 1000 }, (_, i) => ({ ...line, y: 5 + i })),
      box: { width: 100, height: 100 },
      curve: { kind: 'path', path, at: 0.5, inside: false },
    } as unknown as TextBlock;
    const before = performance.now();
    const outline = textOutline(block);
    // Each row took most of a second.
    expect(performance.now() - before).toBeLessThan(3000);
    expect(outline).toHaveLength(10 * 1000);
    expect(outline.every(Number.isFinite)).toBe(true);
  });
});

describe('small things', () => {
  it('leaves out dashes of which nothing is left', () => {
    expect(dashOf([1, 0.5])).toBe('1 0.5');
    expect(dashOf([0, 2])).toBe('0 2');
    expect(dashOf([0.00004, 0.00001])).toBe('');
    expect(dashOf([])).toBe('');
  });

  it('fills in only what was given', () => {
    expect(fillIn('{constructor} {title}', { title: 'Shore' })).toBe('{constructor} Shore');
  });
});

describe('what a document says about a sound', () => {
  const map = demoMap('ballast');
  it('is believed when it fits what is measured', () => {
    const shifted = map.rmsEnvelope.map((value) => value * 1.01);
    expect(alike(map, { ...map, rmsEnvelope: shifted })).toBe(true);
    expect(alike(map, demoMap('tidewater'))).toBe(false);
    expect(alike({ ...map, duration: map.duration * 2 }, map)).toBe(false);
    const silent = { ...map, spectrum: new Float32Array(map.spectrum.length) };
    expect(alike(silent, map)).toBe(false);
  });

  it('is written over where it was wrong', async () => {
    const store = await Store.open(newId());
    const wrong = { ...map, rmsEnvelope: map.rmsEnvelope.map(() => 0.5) };
    const write = (id: string, given: typeof map, again: boolean) =>
      store.write(id, {
        ...{ doc: empty(), after: null },
        assets: [
          {
            kind: 'sound',
            key: 's',
            size: 1,
            again,
            load: async () => ({ name: 'a', map: given }),
          },
        ],
      });
    await write('one', wrong, false);
    await write('two', map, false);
    expect((await store.sound('s'))?.map.rmsEnvelope[0]).toBe(0.5);
    await write('three', map, true);
    expect((await store.sound('s'))?.map).toEqual(map);
    store.close();
  });
});
