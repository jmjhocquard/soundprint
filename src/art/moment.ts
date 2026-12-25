import { STEPS } from './features.ts';
import type { Layer } from './geometry.ts';
import { pick } from './marks.ts';
import { type Passage, smooth } from './passage.ts';
import { clamp, ease } from './types.ts';

/** How an artwork goes with its sound as time passes. */
export const MOTIONS = [
  {
    id: 'build',
    name: 'Build up',
    hint: 'Marks arrive as they are heard and stay. At the end the whole drawing is there.',
  },
  {
    id: 'pass',
    name: 'Pass by',
    hint: 'What is heard now stands out, and what is over dies away. The end runs into the start.',
  },
  {
    id: 'pulse',
    name: 'Pulse',
    hint: 'The whole drawing grows and shrinks with the loudness of the moment.',
  },
] as const;
export type MotionId = (typeof MOTIONS)[number]['id'];

/** One moment of an artwork in motion. The same one always gives the same marks. */
export interface Moment {
  how: MotionId;
  /** Where in the passage it is, 0 to 1. */
  at: number;
  /** How long a mark takes to come and go, as a share of the passage. */
  length: number;
  /** How far what is not heard goes away. At 1 nothing of it is left. */
  depth: number;
}

/** Below this nothing is left of a mark that anyone could see. */
const GONE = 0.02;

/** How much of a mark there is, 0 to 1, by the time it sounds. */
export function gainAt(moment: Moment, passage: Passage): (time: number) => number {
  const { how, at, depth } = moment;
  const length = Math.max(0.002, moment.length);
  const left = 1 - depth;
  const full = (share: number) => left + depth * share;
  if (how === 'build') return (time) => full(ease(1 - (time - at) / length));
  if (how === 'pass') {
    // It comes quickly and goes slowly, as a struck string does.
    const [before, after] = [length * 0.2, length * 0.8];
    return (time) => {
      const past = (((at - time) % 1) + 1) % 1;
      const ahead = 1 - past;
      return full(Math.max(ease(1 - past / after), ease(1 - ahead / before)));
    };
  }
  const track = smooth(passage.loudness(STEPS), STEPS, 1, length * 0.06 * STEPS);
  const most = track.reduce((a, b) => Math.max(a, b), 0) || 1;
  const now = full(clamp((track[Math.min(STEPS - 1, Math.floor(at * STEPS))] as number) / most));
  return () => now;
}

/** Finished marks as they are at one moment: thinner lines, smaller dots and shapes. */
export function marksAt(layers: readonly Layer[], gain: (time: number) => number): Layer[] {
  return layers.flatMap((layer) => {
    const shares = Float32Array.from(layer.times, gain);
    const kept: number[] = [];
    let whole = true;
    shares.forEach((share, i) => {
      if (share >= GONE) kept.push(i);
      if (share < 0.999) whole = false;
    });
    if (whole) return layer;
    if (kept.length === 0) return [];
    const part = pick(layer, kept);
    kept.forEach((from, i) => {
      const share = shares[from] as number;
      if (part.kind === 'dots') (part.radii[i] as number) *= share;
      else if (part.kind === 'lines') (part.widths[i] as number) *= share;
      else shrink(part.points, part.starts[i] as number, part.starts[i + 1] as number, share);
    });
    return part;
  });
}

/** Towards the middle of its own outline, so that it stays where it is. */
function shrink(points: Float32Array, from: number, to: number, share: number): void {
  let [x, y] = [0, 0];
  for (let p = from; p < to; p++) {
    x += points[p * 2] as number;
    y += points[p * 2 + 1] as number;
  }
  const count = Math.max(1, to - from);
  x /= count;
  y /= count;
  for (let p = from; p < to; p++) {
    points[p * 2] = x + ((points[p * 2] as number) - x) * share;
    points[p * 2 + 1] = y + ((points[p * 2 + 1] as number) - y) * share;
  }
}
