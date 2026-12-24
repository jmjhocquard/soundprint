import type { Landmark, Passage } from './passage.ts';

/**
 * Where one part of the music ends and the next begins, `count` parts from 0
 * to 1. Sections come first, then the strongest moments, but never two close
 * together. Where nothing stands out, the longest part is halved.
 */
export function cutsOf(passage: Passage, count: number): number[] {
  const cuts = [0, 1];
  const apart = 0.42 / count;
  const add = (time: number) => {
    if (cuts.length <= count && cuts.every((cut) => Math.abs(cut - time) > apart)) cuts.push(time);
  };
  for (const time of passage.sections()) add(time);
  for (const { time } of passage.landmarks(240).sort((a, b) => b.strength - a.strength)) add(time);
  while (cuts.length <= count) {
    cuts.sort((a, b) => a - b);
    let widest = 1;
    for (let i = 2; i < cuts.length; i++) {
      const long = (k: number) => (cuts[k] as number) - (cuts[k - 1] as number);
      if (long(i) > long(widest) + 1e-9) widest = i;
    }
    cuts.push(((cuts[widest] as number) + (cuts[widest - 1] as number)) / 2);
  }
  return cuts.sort((a, b) => a - b);
}

/** Mean of anything that can be read along time, over a part of it. */
export function meanOf(read: (time: number) => number, from: number, to: number): number {
  const reads = 16;
  let sum = 0;
  for (let i = 0; i < reads; i++) sum += read(from + ((to - from) * (i + 0.5)) / reads);
  return sum / reads;
}

/**
 * The `count` strongest moments that do not crowd together in time, strongest
 * first. Steady music has many equal attacks, and the first few of them would
 * otherwise stand for the whole piece.
 */
export function apart(passage: Passage, count: number): Landmark[] {
  const all = passage.landmarks(240).sort((a, b) => b.strength - a.strength || a.time - b.time);
  const found: Landmark[] = [];
  for (let room = 0.5 / count; found.length < Math.min(count, all.length); room /= 2) {
    for (const moment of all) {
      if (found.length === count) break;
      if (found.includes(moment)) continue;
      if (found.every(({ time }) => Math.abs(time - moment.time) >= room)) found.push(moment);
    }
    if (room < 1e-4) break;
  }
  return found.sort((a, b) => b.strength - a.strength || a.time - b.time);
}
