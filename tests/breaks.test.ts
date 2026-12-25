import { beforeAll, describe, expect, it } from 'vitest';
import type { Sizing, TextStyle } from '../src/doc/types.ts';
import { fill, furthest, narrowest, narrowestOfMany } from '../src/text/breaks.ts';
import { layOutText, type Typefaces } from '../src/text/layout.ts';
import { classicTypefaces } from './support/typefaces.ts';

describe('the furthest that fits', () => {
  it('is found from every guess', () => {
    for (let limit = 2; limit <= 40; limit++) {
      for (let guess = 0; guess <= 45; guess++) {
        expect(furthest(guess, 2, 40, (n) => n <= limit)).toBe(limit);
      }
    }
  });

  it('is found with few tries when the guess is near', () => {
    let tries = 0;
    const fits = (n: number) => {
      tries++;
      return n <= 5000;
    };
    expect(furthest(4998, 1, 10000, fits)).toBe(5000);
    expect(tries).toBeLessThan(8);
    tries = 0;
    expect(furthest(1, 1, 10000, fits)).toBe(5000);
    expect(tries).toBeLessThan(40);
  });
});

describe('breaks', () => {
  const sizes = [5, 3, 8, 2, 2, 9, 1, 4, 4, 7, 3, 6];
  const gap = 1;
  const width = (from: number, to: number) =>
    sizes.slice(from, to).reduce((sum, size) => sum + size, 0) + gap * (to - from - 1);
  const widest = (starts: readonly number[]) =>
    Math.max(...starts.map((from, i) => width(from, starts[i + 1] ?? sizes.length)));

  it('fill each line as far as it goes, however poor the estimate is', () => {
    const wanted: number[] = [];
    for (let from = 0; from < sizes.length; ) {
      wanted.push(from);
      let to = from + 1;
      while (to < sizes.length && width(from, to + 1) <= 12) to++;
      from = to;
    }
    for (const factor of [0, 0.3, 1, 5]) {
      expect(fill(sizes.length, width, (i) => (sizes[i] as number) * factor, 12)).toEqual(wanted);
    }
  });

  it('put a part that is too wide on a line of its own', () => {
    expect(
      fill(
        3,
        (from, to) => (to - from) * 20,
        () => 20,
        12,
      ),
    ).toEqual([0, 1, 2]);
  });

  it('of a long text are as narrow as those of a short one', () => {
    const exact = [...narrowest(sizes.length, 20, width)];
    const many = [...narrowestOfMany(sizes, gap, 20)];
    expect(exact).toHaveLength(sizes.length);
    expect(many).toHaveLength(sizes.length);
    exact.forEach((starts, i) => {
      const other = many[i]?.starts ?? [];
      expect(starts).toHaveLength(i + 1);
      expect(other).toHaveLength(i + 1);
      expect(widest(other)).toBeCloseTo(widest(starts), 1);
    });
  });
});

describe('long texts', () => {
  let faces: Typefaces;
  beforeAll(async () => {
    faces = await classicTypefaces();
  });
  const style: TextStyle = {
    font: 'gloock',
    italic: false,
    axes: {},
    size: 5,
    tracking: 0,
    leading: 1.2,
    paragraph: 0,
    case: 'typed',
    align: 'start',
    features: {},
  };
  const words = (count: number) =>
    Array.from({ length: count }, (_, i) => `word${i % 97}`).join(' ');
  const cases: [string, string, Sizing][] = [
    ['one line of a page of text', words(1500), { mode: 'width', lines: 1 }],
    ['a page in a fitted title', words(1500), { mode: 'fit', lines: 200 }],
    ['thousands of short words', 'a '.repeat(5000), { mode: 'fit', lines: 200 }],
    ['one word of thousands of letters', 'x'.repeat(10000), { mode: 'width' }],
    ['thousands of ideographs', '\u97f3\u697d'.repeat(5000), { mode: 'width', even: true }],
  ];
  // These took from 12 seconds to minutes, and a gigabyte, when each break was tried in full.
  it.each(cases)('are set at once: %s', (_, text, sizing) => {
    for (const width of [100, 10000]) {
      const before = performance.now();
      const block = layOutText({ text, style, sizing, width, height: 100 }, faces);
      expect(performance.now() - before).toBeLessThan(2500);
      expect(block.size).toBeGreaterThan(0);
      expect(block.lines.length).toBeGreaterThan(0);
      if (sizing.mode === 'fit') {
        expect(block.width).toBeLessThanOrEqual(width + 1e-6);
        expect(block.height + block.depth).toBeLessThanOrEqual(100 + 1e-6);
      } else {
        for (const line of block.lines) expect(line.width).toBeLessThanOrEqual(width + 1e-6);
      }
    }
  });

  it('keep all their words when they are fitted', () => {
    const text = words(400);
    const block = layOutText(
      { text, style, sizing: { mode: 'fit', lines: 60 }, width: 100, height: 100 },
      faces,
    );
    expect(block.lines.map((line) => line.text).join(' ')).toBe(text);
    const three = layOutText(
      { text, style, sizing: { mode: 'fit', lines: 3, exact: true }, width: 100, height: 100 },
      faces,
    );
    expect(three.lines).toHaveLength(3);
  });
});
