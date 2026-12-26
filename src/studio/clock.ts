import { formatDuration } from '../doc/figures.ts';

/** The tenths of a second that have gone by. A little more, because 14.7 is stored as slightly less. */
const tenthsOf = (seconds: number): number => Math.floor(seconds * 10 + 1e-6);

/** A moment in the sound, to the tenth of a second. */
export function formatClock(seconds: number): string {
  const tenths = tenthsOf(seconds);
  const whole = Math.floor(tenths / 10);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}.${tenths % 10}`;
}

/** From when to when a passage goes, and how long it is. Tenths count in a short one. */
export function passageWords(from: number, to: number): { span: string; long: string } {
  const short = to - from < 10;
  // What the two ends say has to add up to the length, and the clock says the same where one begins.
  const [start, end] = [from, to].map((time) =>
    short ? tenthsOf(time) / 10 : Math.round(time),
  ) as [number, number];
  const long = end - start;
  if (short)
    return { span: `${formatClock(start)}–${formatClock(end)}`, long: `${long.toFixed(1)} s` };
  return {
    span: `${formatDuration(start)}–${formatDuration(end)}`,
    long: long < 60 ? `${long} s` : formatDuration(long),
  };
}
