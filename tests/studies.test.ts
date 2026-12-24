import { expect, it } from 'vitest';
import { DEMO_RATE } from '../src/audio/demos.ts';
import { extract } from '../src/audio/extract.ts';
import type { SoundMap } from '../src/audio/soundmap.ts';
import { renderStudy, STUDIES } from './support/studies.ts';

const mean = (values: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i] as number;
  return sum / values.length;
};

/** Each measure is scaled so that 1 is a difference anyone would hear. */
function character(map: SoundMap): number[] {
  const levels = [...map.rmsEnvelope].sort((a, b) => a - b);
  const level = (share: number) =>
    20 * Math.log10((levels[Math.floor(share * (levels.length - 1))] as number) + map.peak * 1e-4);
  return [
    (level(0.95) - level(0.1)) / 12,
    mean(map.centroid) * 6,
    map.onsets.length / map.duration / 2,
    map.tempo ? 1 : 0,
    mean(map.correlation) * 2,
    mean(map.balance.map(Math.abs)) * 4,
    map.duration / 20,
  ];
}

const measured = new Map<string, number[]>();

it.each(STUDIES)('$id renders the same sound every time', ({ id, seconds }) => {
  const [left, right] = renderStudy(id);
  const again = renderStudy(id);
  expect(left.length).toBe(Math.round(seconds * DEMO_RATE));
  expect(Buffer.from(left.buffer).equals(Buffer.from(again[0].buffer))).toBe(true);
  expect(Buffer.from(right.buffer).equals(Buffer.from(again[1].buffer))).toBe(true);

  const map = extract([left, right], DEMO_RATE);
  const decibels = 20 * Math.log10(map.peak);
  if (id === 'faint') expect(decibels).toBeCloseTo(-52, 1);
  else expect(decibels).toBeGreaterThan(-1.1);
  expect(map.peak).toBeLessThan(1);
  measured.set(id, character(map));
});

it('differ from each other in what the analysis measures', () => {
  const all = [...measured];
  expect(all).toHaveLength(STUDIES.length);
  for (const [i, [id, one]] of all.entries()) {
    for (const [other, two] of all.slice(i + 1)) {
      const apart = Math.hypot(...one.map((value, k) => value - (two[k] as number)));
      expect(apart, `${id} and ${other}`).toBeGreaterThan(0.7);
    }
  }
});
