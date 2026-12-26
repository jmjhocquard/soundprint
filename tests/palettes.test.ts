import { describe, expect, it } from 'vitest';
import { FEATURE_IDS } from '../src/art/features.ts';
import { contrast, isColour, toOklab, toOklch } from '../src/doc/colour.ts';
import { NAMED_PALETTES, type NamedPalette, PALETTE_GROUPS } from '../src/doc/palettes.ts';
import { readDoc } from '../src/doc/read.ts';
import type { Palette } from '../src/doc/types.ts';
import * as edit from '../src/editor/palettes.ts';
import { readSwatches } from '../src/editor/swatches.ts';
import { openingDoc } from '../src/studio/start.ts';
import { MOST_SAVED, withPalettes } from '../src/studio/usePalettes.ts';
import { PALETTES } from '../src/v1/options.ts';
import { DEMO_IDS, demoMap, silentMap } from './support/sounds.ts';

const apart = (a: string, b: string) => {
  const [one, two] = [toOklab(a), toOklab(b)];
  return Math.hypot(one[0] - two[0], one[1] - two[1], one[2] - two[2]);
};
const expectSound = ({ paper, inks }: Omit<Palette, 'id'>) => {
  for (const hex of [paper, ...inks]) expect(hex).toMatch(/^#[\da-f]{6}$/);
  expect(inks.length).toBeGreaterThan(0);
  expect(inks.length).toBeLessThanOrEqual(8);
  expect(contrast(inks[0] as string, paper)).toBeGreaterThanOrEqual(edit.LEAST_CONTRAST);
};
const PLAIN: Palette = { id: 'custom', paper: '#ffffff', inks: ['#112233', '#cc3311', '#2255cc'] };

/** An Adobe Swatch Exchange file. A name alone opens a group. */
function swatches(blocks: readonly (string | [string, string, readonly number[]])[]): ArrayBuffer {
  const bytes: number[] = [];
  const u16 = (value: number) => bytes.push(value >> 8, value & 255);
  const u32 = (value: number) => {
    u16(value >>> 16);
    u16(value & 0xffff);
  };
  const name = (text: string) => {
    u16(text.length + 1);
    for (const char of `${text}\0`) u16(char.charCodeAt(0));
  };
  bytes.push(...Buffer.from('ASEF'));
  u16(1);
  u16(0);
  u32(blocks.length);
  for (const block of blocks) {
    if (typeof block === 'string') {
      u16(0xc001);
      u32(2 + (block.length + 1) * 2);
      name(block);
      continue;
    }
    const [model, called, values] = block;
    u16(1);
    u32(2 + (called.length + 1) * 2 + 4 + values.length * 4 + 2);
    name(called);
    bytes.push(...Buffer.from(model));
    for (const value of values) {
      const four = Buffer.alloc(4);
      four.writeFloatBE(value);
      bytes.push(...four);
    }
    u16(2);
  }
  return new Uint8Array(bytes).buffer;
}

describe('the palettes to start from', () => {
  it('have names of their own, and words can be read in each', () => {
    expect(new Set(NAMED_PALETTES.map(({ id }) => id)).size).toBe(NAMED_PALETTES.length);
    expect(new Set(NAMED_PALETTES.map(({ name }) => name)).size).toBe(NAMED_PALETTES.length);
    expect(PALETTE_GROUPS).toHaveLength(12);
    for (const palette of NAMED_PALETTES) expectSound(palette);
  });

  it('hold colours that differ from each other and from their paper', () => {
    for (const { id, paper, inks } of NAMED_PALETTES) {
      const all = [paper, ...inks];
      all.forEach((one, i) => {
        for (const other of all.slice(i + 1)) {
          expect(apart(one, other), `${id}: ${one} ${other}`).toBeGreaterThan(0.09);
        }
      });
    }
  });

  it('include every one of 1.x, unchanged', () => {
    for (const { id, paper, inks } of PALETTES) {
      expect(NAMED_PALETTES.find((one) => one.id === id)).toMatchObject({
        paper: paper.toLowerCase(),
        inks: inks.map((ink) => ink.toLowerCase()),
      });
    }
  });
});

describe('fewer colours', () => {
  it('keep the main ink and the number of inks', () => {
    for (const { paper, inks } of NAMED_PALETTES) {
      for (const tones of [1, 2, 3] as const) {
        const next = edit.toned({ paper, inks }, tones);
        expect(next.paper).toBe(paper);
        expect(next.inks).toHaveLength(Math.max(3, inks.length));
        expect(next.inks.slice(0, Math.min(tones, inks.length))).toEqual(inks.slice(0, tones));
        expect(new Set(next.inks).size).toBe(next.inks.length);
      }
    }
  });

  it('are tints of one hue when there is one', () => {
    const { inks } = edit.toned(PLAIN, 1);
    const hue = toOklch('#112233')[2];
    for (const ink of inks) expect(Math.abs(toOklch(ink)[2] - hue)).toBeLessThan(8);
    const steps = inks.map((ink) => contrast(ink, '#ffffff'));
    expect(steps).toEqual([...steps].sort((a, b) => b - a));
    // Even the palest still shows.
    expect(steps.at(-1)).toBeGreaterThan(1.3);
  });

  it('are found for a palette that has only one', () => {
    const { inks } = edit.toned({ paper: '#ffffff', inks: ['#000000'] }, 3);
    expect(new Set(inks).size).toBe(3);
    for (const ink of inks) expect(contrast(ink, '#ffffff')).toBeGreaterThan(1.3);
  });

  it('leave a document that can be read again', () => {
    const doc = openingDoc();
    const next = edit.makeMain(edit.setPalette(doc, { id: 'custom', ...edit.toned(PLAIN, 2) }), 1);
    expect(next.palette.inks.slice(0, 2)).toEqual(['#cc3311', '#112233']);
    expect(edit.makeMain(doc, 0)).toBe(doc);
    expect(edit.makeMain(doc, 7)).toBe(doc);
    expect(readDoc(JSON.parse(JSON.stringify(next)))).toMatchObject({ ok: true, doc: next });
  });
});

describe('a palette from a picture', () => {
  /** Stripes of flat colours, each so many pixels wide. */
  const striped = (stripes: readonly [string, number][], alpha = 255) => {
    const width = stripes.reduce((sum, [, wide]) => sum + wide, 0);
    const height = 40;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      let x = 0;
      for (const [hex, wide] of stripes) {
        const rgb = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
        for (let i = 0; i < wide; i++, x++) data.set([...rgb, alpha], (y * width + x) * 4);
      }
    }
    return { width, height, data };
  };

  it('finds the colours that are there, the commonest as the paper', () => {
    const given: [string, number][] = [
      ['#f0e4c8', 60],
      ['#1b3a5c', 25],
      ['#d94f2a', 10],
      ['#4f9d69', 5],
    ];
    const found = edit.fromPicture(striped(given));
    if (!found) throw new Error('Nothing was found.');
    expectSound(found);
    expect(apart(found.paper, '#f0e4c8')).toBeLessThan(0.03);
    expect(found.inks).toHaveLength(3);
    expect(apart(found.inks[0] as string, '#1b3a5c')).toBeLessThan(0.03);
    for (const [hex] of given.slice(1)) {
      expect(Math.min(...found.inks.map((ink) => apart(ink, hex)))).toBeLessThan(0.03);
    }
    expect(edit.fromPicture(striped(given))).toEqual(found);
  });

  it('copes with one colour, with none, and with noise', () => {
    const one = edit.fromPicture(striped([['#777777', 50]]));
    expect(one?.inks).toHaveLength(1);
    if (one) expectSound(one);
    expect(edit.fromPicture(striped([['#777777', 50]], 0))).toBeNull();
    const data = new Uint8ClampedArray(200 * 200 * 4).map((_, i) =>
      i % 4 === 3 ? 255 : (i * 7919 + ((i * i) >> 5)) % 256,
    );
    const noise = edit.fromPicture({ width: 200, height: 200, data });
    if (!noise) throw new Error('Nothing was found.');
    expectSound(noise);
  });
});

describe('a palette from a sound', () => {
  it('is the same for the same sound, and another for each scheme', () => {
    for (const id of DEMO_IDS) {
      const all = Array.from({ length: edit.SOUND_SCHEMES }, (_, i) =>
        edit.fromSound(demoMap(id), i),
      );
      for (const palette of all) {
        expectSound(palette);
        for (const ink of palette.inks) expect(apart(ink, palette.paper)).toBeGreaterThan(0.09);
      }
      expect(new Set(all.map(({ paper }) => paper)).size).toBe(all.length);
      expect(edit.fromSound(demoMap(id), edit.SOUND_SCHEMES)).toEqual(all[0]);
    }
    const papers = DEMO_IDS.map((id) => edit.fromSound(demoMap(id), 2).paper);
    expect(new Set(papers).size).toBeGreaterThan(1);
    expectSound(edit.fromSound(silentMap(), 0));
    expectSound(edit.fromSound(silentMap(), -1));
  });
});

describe('palettes from files', () => {
  const [first, second] = [NAMED_PALETTES[3], NAMED_PALETTES[20]] as const;
  it('come back as they were written', () => {
    if (!first || !second) throw new Error('Too few palettes.');
    const back = edit.readPalettes(edit.writePalettes([first, second]));
    expect(back).toEqual([
      { ...first, id: 'custom' },
      { ...second, id: 'custom' },
    ]);
  });

  it('are read from what other programs and sites give', () => {
    const wanted = { paper: '#e9c46a', inks: ['#264653', '#2a9d8f'] };
    for (const text of [
      'https://example.com/palette/264653-2a9d8f-e9c46a',
      ':root { --a: #264653; --b: #2A9D8Fff; --c: #e9c46a }',
      '["#264653","#2a9d8f","#e9c46a"]',
      '{"name":"Shore","colors":["#264653","#2a9d8f","#e9c46a"]}',
      'GIMP Palette\nName: Shore\nColumns: 3\n#\n 38 70 83 Deep\n 42 157 143\n233 196 106\tSand\n',
    ]) {
      const [read, ...others] = edit.readPalettes(text);
      expect(read, text).toMatchObject(wanted);
      expect(others).toEqual([]);
      expect(read?.name).toMatch(/Shore|Imported/);
    }
    expect(edit.readPalettes('#fff #123')[0]).toMatchObject({
      paper: '#ffffff',
      inks: ['#112233'],
    });
  });

  it('may be written short in JSON too', () => {
    expect(edit.readPalettes('["#fff","#000","#f00"]')[0]).toMatchObject({ paper: '#ffffff' });
    expect(edit.readPalettes('{"paper":"#FFF","inks":["#123"]}')[0]).toMatchObject({
      ...{ paper: '#ffffff', inks: ['#112233'] },
    });
  });

  it('come from Adobe swatches, a palette for each group', () => {
    const file = swatches([
      ['RGB ', 'Night', [38 / 255, 70 / 255, 83 / 255]],
      ['Gray', 'White', [1]],
      'Print shop',
      ['CMYK', 'Paper', [0, 0, 0, 0]],
      ['CMYK', 'Red', [0, 1, 1, 0]],
      ['LAB ', 'Middle', [0.5, 0, 0]],
    ]);
    const [loose, group, ...others] = edit.readPaletteFile(file, 'Shore');
    expect(others).toEqual([]);
    expect(loose).toMatchObject({ name: 'Shore', paper: '#ffffff', inks: ['#264653'] });
    expect(group).toMatchObject({ name: 'Print shop', paper: '#ffffff' });
    expect(group?.inks).toContain('#ff0000');
    expect(readSwatches(file)).toEqual([
      { name: '', colours: ['#264653', '#ffffff'] },
      { name: 'Print shop', colours: ['#ffffff', '#ff0000', '#777777'] },
    ]);
    // One that was cut off gives what it has, and never throws.
    for (let end = 0; end < file.byteLength; end += 3) {
      expect(() => edit.readPaletteFile(file.slice(0, end), 'Cut')).not.toThrow();
    }
    const words = new TextEncoder().encode('#fff #123');
    expect(edit.readPaletteFile(words.buffer as ArrayBuffer, 'Words')).toHaveLength(1);
  });

  it('never push out what somebody has saved', () => {
    const one = (i: number): NamedPalette => ({
      ...{ id: 'custom', name: `P${i}`, paper: '#ffffff' },
      inks: [`#${i.toString(16).padStart(6, '0')}`],
    });
    const mine = [one(1), one(2)];
    const { all, left } = withPalettes(
      mine,
      Array.from({ length: 80 }, (_, i) => one(i + 2)),
    );
    expect(all).toHaveLength(MOST_SAVED);
    expect(left).toBe(21);
    expect(all).toContainEqual(one(1));
    // Colours that are there already take no room, only the new name.
    const again = withPalettes(all, [{ ...one(2), name: 'Again' }]);
    expect(again.left).toBe(0);
    expect(again.all).toHaveLength(MOST_SAVED);
    expect(again.all[0]?.name).toBe('Again');
  });

  it('are none in anything else', () => {
    for (const text of [
      ...['', 'null', '7', '{}', '[]', '[1,2]', '{"palettes":7}', '{"palettes":[null,{}]}'],
      ...[
        'Dear reader',
        '#12',
        '#123456',
        'GIMP Palette\n999 1 1\n',
        '{"paper":"red","inks":["x"]}',
      ],
      ...['x'.repeat(3_000_000)],
    ]) {
      expect(edit.readPalettes(text), text.slice(0, 40)).toEqual([]);
    }
    const many = edit.readPalettes(
      JSON.stringify({ paper: '#ffffff', inks: Array(50).fill('#000000'), name: 'n'.repeat(500) }),
    );
    expect(many[0]?.inks).toHaveLength(8);
    expect(many[0]?.name).toHaveLength(60);
  });
});

describe('gradients to start from', () => {
  it('are whole for every palette, and run from one end to the other', () => {
    for (const palette of [PLAIN, { ...PLAIN, inks: ['#000000'] }, ...NAMED_PALETTES]) {
      for (const from of ['ink1', 'paper', '#808080', '#ff000080']) {
        for (const { id, stops } of edit.RAMPS) {
          const made = stops(palette, from);
          expect(made.length, id).toBeGreaterThan(1);
          expect([made[0]?.at, made.at(-1)?.at]).toEqual([0, 1]);
          for (const { colour } of made) expect(isColour(colour), `${id} ${colour}`).toBe(true);
        }
      }
    }
  });

  it('change one thing about a colour: how light, how strong, which hue', () => {
    const lch = (id: string) =>
      edit.RAMPS.find((ramp) => ramp.id === id)
        ?.stops(PLAIN, '#2255cc')
        .map(({ colour }) => toOklch(colour)) ?? [];
    const lights = lch('light').map(([l]) => l);
    expect(lights).toEqual([...lights].sort((a, b) => a - b));
    const strengths = lch('strength').map(([, c]) => c);
    expect(strengths[0]).toBeLessThan(0.01);
    expect(strengths).toEqual([...strengths].sort((a, b) => a - b));
    const hues = lch('hues').map(([, , h]) => Math.round(h / 60) % 6);
    expect(new Set(hues).size).toBe(6);
    // Any measurement can decide where on the gradient a mark lands.
    expect(FEATURE_IDS.length).toBeGreaterThan(8);
  });
});
