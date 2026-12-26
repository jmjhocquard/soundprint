import { expect, test } from 'vitest';
import { BANDS, COLUMNS, type SoundMap } from '../src/audio/soundmap.ts';
import { registersOf } from '../src/studio/strip.ts';
import { demoMap } from './support/sounds.ts';

const mapOf = (level: (column: number, band: number) => number) => {
  const spectrum = new Float32Array(COLUMNS * BANDS);
  for (let c = 0; c < COLUMNS; c++) {
    for (let b = 0; b < BANDS; b++) spectrum[c * BANDS + b] = level(c, b);
  }
  return { spectrum } as SoundMap;
};
const most = (levels: Float32Array) => levels.reduce((a, b) => Math.max(a, b), 0);

test('silence prints nothing in any row', () => {
  for (const row of registersOf(mapOf(() => 0))) expect(most(row)).toBe(0);
});

test('the floor of a recording is not blown up into music', () => {
  for (const row of registersOf(mapOf(() => 0.1))) expect(most(row)).toBe(0);
});

test('a steady low tone fills the lows from end to end, and only them', () => {
  const [lows, middles, highs] = registersOf(mapOf((_, b) => (b < BANDS / 3 ? 0.8 : 0)));
  expect(Math.min(...lows)).toBeCloseTo(1, 5);
  expect(most(middles) + most(highs)).toBe(0);
});

test('a real piece moves in every row, between nothing and full', () => {
  for (const row of registersOf(demoMap('ballast'))) {
    expect(most(row)).toBeCloseTo(1, 5);
    expect(Math.min(...row)).toBeLessThan(0.2);
    expect(row.every(Number.isFinite)).toBe(true);
  }
});

test('the same sound is read once', () => {
  const map = demoMap('ballast');
  expect(registersOf(map)).toBe(registersOf(map));
});
