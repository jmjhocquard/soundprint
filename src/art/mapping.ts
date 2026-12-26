import { between, FEATURES, type FeatureId, STEPS } from './features.ts';
import { type Passage, smooth } from './passage.ts';

export type Combine = 'multiply' | 'add' | 'most' | 'least' | 'minus';

/** Joins something measured in the sound to something that is drawn. */
export interface Mapping {
  from: FeatureId;
  /** A second measurement, and how the two become one. */
  with?: { from: FeatureId; how: Combine } | undefined;
  /** A parameter of the family, or one of `MARK_TARGETS`. */
  to: string;
  /** The part of the measurement that is used, 0 to 1. Outside it nothing changes any more. */
  input: readonly [number, number];
  /** What its ends become, in shares of the range of the target. */
  output: readonly [number, number];
  invert: boolean;
  /** 0 keeps every detail, 1 averages over about a tenth of the passage. */
  smooth: number;
  /** Below this the measurement counts as nothing. */
  threshold: number;
  /** -1 rises fast then levels off, 0 is a straight line, 1 starts slowly. */
  curve: number;
  /** 0 is continuous. Otherwise the number of values it can take. */
  steps: number;
  off?: boolean | undefined;
}

export const newMapping = (from: FeatureId, to: string): Mapping => ({
  from,
  to,
  input: [0, 1],
  output: [0, 1],
  invert: false,
  smooth: 0.1,
  threshold: 0,
  curve: 0,
  steps: 0,
});

const COMBINE: Record<Combine, (a: number, b: number) => number> = {
  multiply: (a, b) => a * b,
  add: (a, b) => Math.min(1, a + b),
  most: Math.max,
  least: Math.min,
  minus: (a, b) => Math.max(0, a - b),
};

/** What a mapping listens to, before anything is done with it. */
export function heardBy({ from, with: second }: Mapping, passage: Passage): Float32Array {
  const first = FEATURES[from].read(passage);
  const other = second && FEATURES[second.from].read(passage);
  const track = new Float32Array(STEPS);
  for (let i = 0; i < STEPS; i++) {
    const time = (i + 0.5) / STEPS;
    const value = first(time);
    track[i] = second && other ? COMBINE[second.how](value, other(time)) : value;
  }
  return track;
}

/** What a mapping gives at each moment, in shares of the range of its target. */
export function follow(mapping: Mapping, passage: Passage): (time: number) => number {
  const { input, output, invert, threshold, curve, steps } = mapping;
  let track = heardBy(mapping, passage);
  if (mapping.smooth > 0) track = smooth(track, STEPS, 1, mapping.smooth ** 2 * 0.1 * STEPS);
  const [low, high] = input;
  const span = high - low;
  const power = 4 ** Math.max(-1, Math.min(1, curve));
  const levels = Math.round(steps);
  return between(
    track.map((value) => {
      let t = value < threshold ? 0 : value;
      // An empty input range is a switch.
      t = Math.abs(span) < 1e-6 ? (t >= low ? 1 : 0) : (t - low) / span;
      t = Math.max(0, Math.min(1, t)) ** power;
      if (levels >= 2) t = Math.min(levels - 1, Math.floor(t * levels)) / (levels - 1);
      if (invert) t = 1 - t;
      return output[0] + (output[1] - output[0]) * t;
    }),
  );
}
