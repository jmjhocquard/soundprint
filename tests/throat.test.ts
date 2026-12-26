import { expect, test, vi } from 'vitest';
import { outlineOf, type TapePlace, TapeSpot, throatOf } from '../src/studio/throat.ts';

const TAPE: TapePlace = { left: 48, width: 1000, from: 48, to: 1048 };
const SHEET = { x: 270, y: 48, width: 500 };

test('runs from the ends of the passage to the corners of the sheet', () => {
  const throat = throatOf({ from: 0.2, to: 0.7 }, TAPE, 48, SHEET);
  expect(throat).toEqual({ top: [200, 700], foot: [270, 770], tall: 48 });
  const outline = outlineOf(throat as NonNullable<typeof throat>);
  expect(outline).toMatch(/^M200 0C200 .* 270 48v2H770v-2C770 .* 700 0Z$/);
});

test('takes the whole sound, and the shortest passage', () => {
  expect(throatOf({ from: 0, to: 1 }, TAPE, 48, SHEET)?.top).toEqual([0, 1000]);
  const [a, b] = throatOf({ from: 0.5, to: 0.51 }, TAPE, 48, SHEET)?.top ?? [];
  expect((b as number) - (a as number)).toBeCloseTo(10);
});

test('stays at the edge of what is seen when the sound is looked at more closely', () => {
  // Twice as long, and the first quarter has gone out of sight.
  const closer: TapePlace = { left: -452, width: 2000, from: 48, to: 1048 };
  expect(throatOf({ from: 0.1, to: 0.5 }, closer, 48, SHEET)?.top).toEqual([0, 500]);
  expect(throatOf({ from: 0.4, to: 0.9 }, closer, 48, SHEET)?.top).toEqual([300, 1000]);
  expect(throatOf({ from: 0, to: 0.1 }, closer, 48, SHEET)?.top).toEqual([0, 0]);
});

test('goes along with a sheet that is moved or larger than the stage, until its top is out of sight', () => {
  expect(throatOf({ from: 0, to: 1 }, TAPE, 48, { x: -300, y: 120, width: 2400 })).toMatchObject({
    foot: [-300, 2100],
    tall: 120,
  });
  expect(throatOf({ from: 0, to: 1 }, TAPE, 48, { ...SHEET, y: 7 })).toBeNull();
  expect(throatOf({ from: 0, to: 1 }, TAPE, 48, { ...SHEET, y: -400 })).toBeNull();
});

test('is not there without a tape', () => {
  expect(throatOf({ from: 0, to: 1 }, null, 48, SHEET)).toBeNull();
  expect(throatOf({ from: 0, to: 1 }, { ...TAPE, width: 0 }, 48, SHEET)).toBeNull();
});

test('is told of a new place, and not of the same one again', () => {
  const spot = new TapeSpot();
  const heard = vi.fn();
  const stop = spot.subscribe(heard);
  spot.set(TAPE);
  spot.set({ ...TAPE });
  expect(heard).toHaveBeenCalledTimes(1);
  expect(spot.get()).toBe(TAPE);
  spot.set(null);
  spot.set(null);
  expect(heard).toHaveBeenCalledTimes(2);
  stop();
  spot.set(TAPE);
  expect(heard).toHaveBeenCalledTimes(2);
});
