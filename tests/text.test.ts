import { beforeAll, describe, expect, it } from 'vitest';
import { fromClassic } from '../src/doc/classic.ts';
import type { Sizing, TextStyle } from '../src/doc/types.ts';
import { unpackFont } from '../src/fonts/container.ts';
import { textOutline } from '../src/scene/outline.ts';
import { FontError, OpenFont } from '../src/text/engine.ts';
import { layOutText, type TextBlock, type Typefaces } from '../src/text/layout.ts';
import { pointsOf } from '../src/text/path.ts';
import { joined, pieces } from '../src/text/shape.ts';
import { VOICES } from '../src/v1/options.ts';
import { openingSettings } from '../src/v1/settings.ts';
import { loadTestType } from './support/fonts.ts';
import { classicTypefaces, libraryTypefaces } from './support/typefaces.ts';
import { FACES, type Face } from './support/v1/model.ts';
import { fitTitle } from './support/v1/title.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});

const STYLE: TextStyle = {
  font: 'fragment-mono',
  italic: false,
  axes: {},
  size: 10,
  tracking: 0,
  leading: 1.4,
  paragraph: 0,
  case: 'typed',
  align: 'start',
  features: {},
};
const set = (
  text: string,
  sizing: Sizing,
  style: Partial<TextStyle> = {},
  width = 100,
  height = 100,
): TextBlock => layOutText({ text, sizing, style: { ...STYLE, ...style }, width, height }, faces);
const shown = (block: TextBlock) => block.lines.map(({ text }) => text);

const NAMES: Record<Face, string> = {
  grotesk: 'schibsted-grotesk',
  wide: 'unbounded',
  condensed: 'big-shoulders',
  serif: 'gloock',
  mono: 'martian-mono',
  gothic: 'grenze-gotisch',
  caption: 'fragment-mono',
};

describe('titles', () => {
  it('come out as in 1.1, line for line', () => {
    const type = loadTestType();
    const titles = [
      'Ballast',
      'The long slow train that never quite arrives at the station',
      'Tip Fire, Voix d\u2019\u00c9t\u00e9',
      'field_recording_2024-11-03_final_master.wav',
      'Ågot Ångström',
      'A',
    ];
    for (const [face, font] of Object.entries(NAMES) as [Face, string][]) {
      const { tracking, leading } = FACES[face];
      for (const title of titles) {
        // opentype.js kerned some pairs of Gloock from the table of another script. HarfBuzz and
        // the browsers do not, so its lines may differ by up to half a hundredth.
        const slack = font === 'gloock' ? 0.005 : 0;
        for (const [width, height, lines] of [
          [2670, 510, 2],
          [900, 1500, 4],
          [3000, 300, 1],
        ] as const) {
          const before = fitTitle(type, title, face, { width, height, maxLines: lines });
          // 1.x never joined f and i, so its links are set without ligatures.
          const style = { font, tracking, leading, features: { liga: 0, clig: 0 } };
          const now = set(title, { mode: 'fit', lines }, style, width, height);
          const label = `${face} "${title}" ${width} x ${height}`;
          expect(now.lines.length, label).toBe(before?.lines.length);
          expect(Math.abs(now.size / (before?.size ?? 0) - 1), label).toBeLessThan(5e-5 + slack);
          expect(Math.abs(now.height - (before?.height ?? 0)), label).toBeLessThan(
            0.05 + slack * height,
          );
          expect(Math.abs(now.width - (before?.width ?? 0)), label).toBeLessThan(
            0.1 + slack * width,
          );
          now.lines.forEach((line, i) => {
            const old = before?.lines[i];
            expect(Math.abs(line.x + (old?.left ?? 0)), label).toBeLessThan(0.05 + slack * 50);
            expect(Math.abs(line.y - (old?.baseline ?? 0)), label).toBeLessThan(
              0.05 + slack * height,
            );
          });
        }
      }
    }
  });
});

describe('type that is as large as its box allows', () => {
  /** How far the ink of one line reaches. */
  const inkOf = (block: TextBlock, line: number) => {
    const outline = textOutline({ ...block, lines: block.lines.slice(line, line + 1) });
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let at = 0; at < outline.length; ) {
      const points = pointsOf(outline[at++] as number);
      for (let i = 0; i < points; i++) {
        const [x, y] = [outline[at++] as number, outline[at++] as number];
        [left, right] = [Math.min(left, x), Math.max(right, x)];
        [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
      }
    }
    return { left, top, right, bottom };
  };

  it.each([
    'A',
    'Ballast',
    'ÉÅŶ gjpqy',
    'The long slow train that never quite arrives at the station',
    'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbau',
  ])('keeps all the ink of "%s" inside, and no line touches the next', (title) => {
    for (const [face, font] of Object.entries(NAMES) as [Face, string][]) {
      const { tracking, leading } = FACES[face];
      const block = set(title, { mode: 'fit', lines: 3 }, { font, tracking, leading }, 100, 30);
      expect(block.lines.length, face).toBeGreaterThan(0);
      let above = 0;
      block.lines.forEach((_, i) => {
        const { left, top, right, bottom } = inkOf(block, i);
        expect(left, face).toBeCloseTo(0, 1);
        expect(right, face).toBeLessThanOrEqual(101);
        expect(top, face).toBeGreaterThanOrEqual(above - 0.01);
        above = bottom;
      });
      expect(above, face).toBeLessThanOrEqual(30.01);
    }
  });

  it('breaks lines only where that prints larger', () => {
    const [one = 0, two = 0, three = 0] = [1, 2, 3].map(
      (lines) => set('one two three four five six seven', { mode: 'fit', lines }, {}, 100, 30).size,
    );
    expect(two).toBeGreaterThan(one);
    expect(three).toBeGreaterThanOrEqual(two);
  });
});

describe('old links in the new library', () => {
  it('keep their lines, and their size within a thousandth', async () => {
    const library = await libraryTypefaces();
    for (const { id } of VOICES) {
      const doc = fromClassic({
        ...openingSettings({ title: 'x', artist: '', note: '' }, 'escarpment'),
        voice: id,
      });
      for (const object of doc.objects) {
        if (object.kind !== 'text') continue;
        for (const text of [
          'Ballast',
          'Tip Fire, Voix d\u2019\u00c9t\u00e9',
          'field recording 2024-11-03',
        ]) {
          for (const sizing of [{ mode: 'natural' }, { mode: 'fit', lines: 3 }] as const) {
            const request = { text, style: object.style, sizing, width: 300, height: 90 };
            const [before, now] = [layOutText(request, faces), layOutText(request, library)];
            const label = `${object.style.font}: ${text}`;
            expect(shown(now), label).toEqual(shown(before));
            for (const key of ['size', 'width', 'height'] as const) {
              expect(Math.abs(now[key] / before[key] - 1), `${label}, ${key}`).toBeLessThan(0.0016);
            }
          }
        }
      }
    }
  });
});

describe('flowing text', () => {
  it('breaks where it is told to, and where it must', () => {
    expect(shown(set('one two\nthree', { mode: 'natural' }))).toEqual(['one two', 'three']);
    const wrapped = set('one two three four five', { mode: 'width' }, {}, 65);
    expect(shown(wrapped)).toEqual(['one two', 'three four', 'five']);
    expect(wrapped.lines.every(({ width }) => width <= 65)).toBe(true);
    expect(wrapped.overflows).toBe(false);
  });

  it('breaks a word that is wider than its box instead of leaving it', () => {
    const block = set('incomprehensibilities', { mode: 'width' }, {}, 40);
    expect(shown(block).join('')).toBe('incomprehensibilities');
    expect(block.lines.every(({ width }) => width <= 40)).toBe(true);
  });

  it('breaks evenly when asked, and cuts what is left', () => {
    const even = set('aa bb cc dd ee', { mode: 'width', even: true }, {}, 75);
    // Greedy breaking would fill the first line and leave two words for the second.
    expect(shown(set('aa bb cc dd ee', { mode: 'width' }, {}, 75))).toEqual(['aa bb cc dd', 'ee']);
    expect(shown(even)).toEqual(['aa bb', 'cc dd ee']);
    const cut = set('aaaa bbbb cccc dddd eeee', { mode: 'width', even: true, lines: 1 }, {}, 60);
    expect(cut.lines).toHaveLength(1);
    expect(shown(cut)[0]).toMatch(/\u2026$/);
    expect(cut.overflows).toBe(true);
  });

  it('knows when a box is too small', () => {
    const text = 'one two three four five six seven eight';
    const box = { mode: 'box', down: 'start' } as const;
    expect(set(text, { ...box, overflow: 'show' }, {}, 60, 20).overflows).toBe(true);
    const cut = set(text, { ...box, overflow: 'cut' }, {}, 60, 24);
    expect(cut.lines.length).toBe(2);
    expect(shown(cut).at(-1)).toMatch(/\u2026$/);
    const middle = set('one', { ...box, down: 'centre', overflow: 'show' }, {}, 60, 100);
    expect(middle.lines[0]?.y).toBeCloseTo(50 + middle.height / 2, 5);
  });

  it('aligns, justifies and spreads tabs', () => {
    const right = set('one', { mode: 'width' }, { align: 'end' });
    expect((right.lines[0]?.x ?? 0) + (right.lines[0]?.width ?? 0)).toBeCloseTo(100);
    const full = set('one two three four', { mode: 'width' }, { align: 'justify' }, 90);
    expect(full.lines[0]?.width).toBeCloseTo(90);
    expect(full.lines.at(-1)?.width).toBeLessThan(90);
    const row = set('Peak\t\u22123.0', { mode: 'width' });
    expect(row.lines).toHaveLength(2);
    expect((row.lines[1]?.x ?? 0) + (row.lines[1]?.width ?? 0)).toBeCloseTo(100);
  });

  it('spaces out letters but not the end of a line', () => {
    const [plain, loose] = [
      set('abc', { mode: 'natural' }),
      set('abc', { mode: 'natural' }, { tracking: 0.1 }),
    ];
    expect(loose.width - plain.width).toBeCloseTo(2, 5);
  });

  it('breaks a long title in the way of its script', () => {
    const fit: Sizing = { mode: 'fit', lines: 4, careful: true };
    const title = (text: string, how = fit) => shown(set(text, how, {}, 100, 60));
    const night = '夜の長い音楽と静かな海の記憶について';
    const lines = title(night);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe(night);
    // No line begins with a sign that belongs to the one before.
    for (const line of title('海、海、海、海、海、海、海、海、')) expect(line).not.toMatch(/^、/);
    const thai = 'ความทรงจำของทะเลที่เงียบสงบ';
    expect(title(thai).join('')).toBe(thai);
    // Letters that join are never parted, and Hangul takes no hyphen.
    expect(title('والموسيقىالطويلةجدا')).toHaveLength(1);
    expect(title('조용한바다의기억에대하여그리고밤').join('')).not.toContain('-');
    expect(title('Donaudampfschifffahrtsgesellschaft').join('')).toContain('-');
    // Sheets of 2.0 keep the breaks they were printed with.
    const before: Sizing = { mode: 'fit', lines: 4 };
    const narrow = (how: Sizing) => shown(set('夜の海を渡る', how, {}, 40, 90));
    expect(narrow(before)).toHaveLength(1);
    expect(narrow(fit).length).toBeGreaterThan(1);
    expect(title('والموسيقىالطويلةجدا', before)).toHaveLength(2);
  });

  it('changes case without breaking letters', () => {
    expect(shown(set('stra\u00dfe \u00e9t\u00e9', { mode: 'natural' }, { case: 'upper' }))).toEqual(
      ['STRASSE \u00c9T\u00c9'],
    );
    expect(shown(set('on the \u00e9dge', { mode: 'natural' }, { case: 'title' }))).toEqual([
      'On The \u00c9dge',
    ]);
  });

  it('reports what a font lacks, and nothing for an empty text', () => {
    expect(set('a \u4f60 b', { mode: 'natural' }).missing).toBe('\u4f60');
    expect(set('  ', { mode: 'natural' }).lines).toEqual([]);
  });
});

describe('places to break', () => {
  const split = (text: string) => pieces(text).map((piece) => piece.text);
  it('keeps what belongs together', () => {
    expect(split('well-known 2024-11 a\u00a0b')).toEqual(['well-', 'known', '2024-11', 'a\u00a0b']);
    expect(split('\u97f3\u697d\u3001\u6771\u4eac')).toEqual([
      '\u97f3',
      '\u697d\u3001',
      '\u6771',
      '\u4eac',
    ]);
    expect(joined(pieces('a  b-c \u00add'))).toBe('a  b-c d');
    expect(split('\u0e20\u0e32\u0e29\u0e32\u0e44\u0e17\u0e22').length).toBeGreaterThan(1);
  });
});

describe('font files', () => {
  it('are refused with a reason when they are not fonts', async () => {
    await expect(unpackFont(new ArrayBuffer(4))).rejects.toThrow(FontError);
    await expect(unpackFont(new TextEncoder().encode('<html>not a font').buffer)).rejects.toThrow(
      /not a TTF/,
    );
    const broken = new Uint8Array(200);
    broken.set([0x77, 0x4f, 0x46, 0x46, 0, 1, 0, 0]);
    // Three tables, the first of them far outside the file.
    broken[13] = 3;
    broken[48] = 9;
    await expect(unpackFont(broken.buffer)).rejects.toThrow(/damaged/);
    const empty = new Uint8Array(64);
    empty.set([0, 1, 0, 0]);
    expect(() => new OpenFont(empty)).toThrow(FontError);
  });
});
