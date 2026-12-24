import { expect, it } from 'vitest';
import { analyse, toDecibels } from '../src/audio/analyse.ts';
import { DEMO_RATE, DEMO_SECONDS, renderDemo } from '../src/audio/demo.ts';

const rmsBetween = (data: Float32Array, from: number, to: number) =>
  analyse([data.subarray(from * DEMO_RATE, to * DEMO_RATE)], DEMO_RATE).rms;

it('renders the same 24 seconds every time', () => {
  const [left, right] = renderDemo();
  expect(left).toHaveLength(DEMO_RATE * DEMO_SECONDS);
  expect([left, right]).toEqual(renderDemo());
  expect(left).not.toEqual(right);
});

it('peaks at -1 dBFS, ends in silence and has a real breakdown', () => {
  const [left, right] = renderDemo();
  expect(toDecibels(analyse([left, right], DEMO_RATE).peak)).toBeCloseTo(-1, 3);
  expect(left.at(-1)).toBeCloseTo(0, 6);
  const drop = toDecibels(rmsBetween(left, 13, 20)) - toDecibels(rmsBetween(left, 10.5, 11.4));
  expect(drop).toBeGreaterThan(20);
});
