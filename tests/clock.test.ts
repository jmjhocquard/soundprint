import { expect, test } from 'vitest';
import { formatClock, passageWords } from '../src/studio/clock.ts';

test('says a moment to the tenth of a second', () => {
  expect([0, 9.96, 75.25].map(formatClock)).toEqual(['0:00.0', '0:09.9', '1:15.2']);
});

test('says from when to when a passage goes, in one unit, and how long it is', () => {
  expect(passageWords(13.8, 33.3)).toEqual({ span: '0:14–0:33', long: '19 s' });
  expect(passageWords(0.046, 46)).toEqual({ span: '0:00–0:46', long: '46 s' });
  expect(passageWords(0.6, 46)).toEqual({ span: '0:01–0:46', long: '45 s' });
  expect(passageWords(30, 125)).toEqual({ span: '0:30–2:05', long: '1:35' });
});

test('counts the tenths of a short passage', () => {
  expect(passageWords(14.2, 14.7)).toEqual({ span: '0:14.2–0:14.7', long: '0.5 s' });
  // The clock stands at 0:13.8 there.
  expect(passageWords(13.86, 14.37)).toEqual({ span: '0:13.8–0:14.3', long: '0.5 s' });
  expect(passageWords(0, 0.3)).toEqual({ span: '0:00.0–0:00.3', long: '0.3 s' });
});
