import { expect, it } from 'vitest';
import { DEMO_RATE, DEMOS, renderDemo } from '../src/audio/demos.ts';
import { toDecibels } from '../src/audio/soundmap.ts';
import { demoMap } from './support/sounds.ts';

/** Comparing millions of samples one matcher at a time takes seconds. */
const same = (a: Float32Array, b: Float32Array) =>
  Buffer.from(a.buffer).equals(Buffer.from(b.buffer));

it.each(DEMOS)('renders the same $title every time, in stereo, at -1 dBFS', ({ id, seconds }) => {
  const [left, right] = renderDemo(id);
  expect(left).toHaveLength(Math.round(seconds * DEMO_RATE));
  const again = renderDemo(id);
  expect(same(left, again[0]) && same(right, again[1])).toBe(true);
  expect(same(left, right)).toBe(false);
  // Scanned here rather than measured by the app, and over all of it: some peak late.
  let peak = 0;
  for (const channel of [left, right]) {
    for (const value of channel) peak = Math.max(peak, Math.abs(value));
  }
  expect(toDecibels(peak)).toBeCloseTo(-1, 2);
  // A loop that ends on a loud sample would click.
  expect(Math.abs(left.at(-1) as number)).toBeLessThan(0.01);
});

it('covers rhythm, slow change and melody', () => {
  const [ballast, tidewater, glasswork] = [
    demoMap('ballast'),
    demoMap('tidewater'),
    demoMap('glasswork'),
  ];
  expect(ballast.onsets.length).toBeGreaterThan(150);
  expect(ballast.tempo?.bpm).toBeGreaterThan(120);
  expect(ballast.tempo?.bpm).toBeLessThan(128);
  expect(tidewater.onsets).toHaveLength(0);
  expect(tidewater.tempo).toBeNull();
  expect(glasswork.onsets.length).toBeGreaterThan(80);
  expect(ballast.sections.length).toBeGreaterThan(3);
});
