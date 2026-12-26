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

/** How a mark grows from nothing to all of it. */
export const EASINGS = [
  { id: 'soft', name: 'Soft', hint: 'Starts slowly and settles slowly.' },
  { id: 'even', name: 'Even', hint: 'At the same speed all the way.' },
  { id: 'quick', name: 'Quick', hint: 'Most of a mark is there at once.' },
] as const;
export type EasingId = (typeof EASINGS)[number]['id'];

const CURVES: Record<EasingId, (share: number) => number> = {
  soft: ease,
  even: clamp,
  quick: (share) => 1 - (1 - clamp(share)) ** 3,
};

/** One moment of an artwork in motion. The same one always gives the same marks. */
export interface Moment {
  how: MotionId;
  /** Where in the passage it is, 0 to 1. */
  at: number;
  /** How long a mark takes to come and go, as a share of the passage. */
  length: number;
  /** How far what is not heard goes away. At 1 nothing of it is left. */
  depth: number;
  /** Soft when nothing is said. */
  easing?: EasingId;
  /** How long the passage takes to go by, where that is not its own length. */
  seconds?: number;
}

/** Below this nothing is left of a mark that anyone could see. */
const GONE = 0.02;
/**
 * Seconds over which loudness is evened out at least, and more where it still
 * flickers. The beat of dance music stays, but a whole sheet that flashes faster
 * than that could harm somebody.
 */
const CALM = 0.1;

/** How much of a mark there is, 0 to 1, by the time it sounds. */
export function gainAt(moment: Moment, passage: Passage): (time: number) => number {
  const { how, at, depth } = moment;
  const length = Math.max(0.002, moment.length);
  const curve = CURVES[moment.easing ?? 'soft'];
  const left = 1 - depth;
  const full = (share: number) => left + depth * share;
  if (how === 'build') return (time) => full(curve(1 - (time - at) / length));
  if (how === 'pass') {
    // It comes quickly and goes slowly, as a struck string does.
    const [before, after] = [length * 0.2, length * 0.8];
    return (time) => {
      const past = (((at - time) % 1) + 1) % 1;
      const ahead = 1 - past;
      return full(Math.max(curve(1 - past / after), curve(1 - ahead / before)));
    };
  }
  const pulse = pulseOf(
    passage,
    length,
    moment.easing ?? 'soft',
    moment.seconds ?? passage.seconds,
  );
  const now = full(pulse[Math.min(STEPS - 1, Math.floor(at * STEPS))] as number);
  return () => now;
}

/**
 * How often something goes down by a tenth and up again, in the worst stretch of
 * so many steps. That is what WCAG 2.3.1 calls a flash, if the whole of it is
 * taken for brightness, which is the strictest way to look at a drawing.
 */
export function flashesIn(levels: Float32Array, stretch: number): number {
  const ends: number[] = [];
  let [high, low] = [levels[0] ?? 0, levels[0] ?? 0];
  levels.forEach((level, i) => {
    if (low > high - 0.1) {
      high = Math.max(high, level);
      low = level;
    } else if (level < low) low = level;
    else if (level > low + 0.1) {
      ends.push(i);
      [high, low] = [level, level];
    }
  });
  return ends.reduce((most, end, i) => {
    const first = ends.findIndex((other) => other > end - stretch);
    return Math.max(most, i - first + 1);
  }, 0);
}

const pulses = new WeakMap<object, Map<string, Float32Array>>();

/** The loudness of a passage, evened out until it cannot flash more than three times a second. */
function pulseOf(
  passage: Passage,
  length: number,
  easing: EasingId,
  seconds: number,
): Float32Array {
  const { map, range } = passage;
  const known = pulses.get(map) ?? new Map<string, Float32Array>();
  pulses.set(map, known);
  const key = [range.from, range.to, length, easing, seconds].join();
  let pulse = known.get(key);
  if (!pulse) {
    const loudness = passage.loudness(STEPS);
    let calm = Math.max(length * 0.06, CALM / Math.max(CALM, seconds));
    const second = Math.ceil(STEPS / Math.max(seconds, 1));
    for (;;) {
      const track = smooth(loudness, STEPS, 1, calm * STEPS);
      const most = track.reduce((a, b) => Math.max(a, b), 0) || 1;
      pulse = track.map((value) => CURVES[easing](value / most));
      if (calm > 0.5 || flashesIn(pulse, second) <= 3) break;
      calm *= 1.25;
    }
    // Somebody who drags the slider asks for many of them.
    if (known.size > 40) known.clear();
    known.set(key, pulse);
  }
  return pulse;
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
