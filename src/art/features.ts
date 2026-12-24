import { BANDS } from '../audio/soundmap.ts';
import { similarity } from '../audio/structure.ts';
import { type Passage, smooth } from './passage.ts';

/** Finer than anything drawn along time, and quick to blur. */
export const STEPS = 1024;

export interface Feature {
  name: string;
  /** What a high value means, for people who do not know the term. */
  hint: string;
  /** Measured through the passage, 0 to 1. */
  read(passage: Passage): (time: number) => number;
}

/** Reads a track between its values. */
export function between(values: ArrayLike<number>): (time: number) => number {
  const last = values.length - 1;
  return (time) => {
    const at = Math.max(0, Math.min(last, time * values.length - 0.5));
    const i = Math.floor(at);
    const [a, b] = [values[i] as number, values[Math.min(last, i + 1)] as number];
    return a + (b - a) * (at - i);
  };
}

/** Spread between the quiet and loud ends of the passage, so steady music still moves something. */
function spread(values: Float32Array): Float32Array {
  const sorted = Float32Array.from(values).sort();
  const low = sorted[Math.floor(sorted.length * 0.03)] as number;
  const high = sorted[Math.floor(sorted.length * 0.98)] as number;
  // A property that hardly changes is not blown up into one that does.
  const span = Math.max(high - low, 0.02);
  return values.map((value) => Math.max(0, Math.min(1, (value - low) / span)));
}

/** Energy of a part of the band scale, against its own loudest moment. */
const register = (from: number, to: number) => (passage: Passage) => {
  const { spectrum } = passage.map;
  const [low, high] = [Math.round(from * BANDS), Math.round(to * BANDS)];
  const track = new Float32Array(spectrum.length / BANDS);
  for (let c = 0; c < track.length; c++) {
    let sum = 0;
    for (let b = low; b < high; b++) sum += (spectrum[c * BANDS + b] as number) ** 2;
    track[c] = Math.sqrt(sum / (high - low));
  }
  return between(spread(passage.track(track, STEPS)));
};

const REPEAT_BLOCKS = 256;

/**
 * How surely each moment comes back after something else was heard, 0 to 1.
 * Going away from a moment in either direction, likeness first falls. What it
 * regains later is the return, so a held sound, which never left, has none.
 */
export function repetition({ map, range }: Passage): Float32Array {
  const blocks = REPEAT_BLOCKS;
  const alike = similarity(map.spectrum, map.chroma, blocks, range.from, range.to);
  return Float32Array.from({ length: blocks }, (_, i) => {
    let most = 0;
    for (const step of [-1, 1]) {
      let least = 1;
      for (let j = i + step; j >= 0 && j < blocks; j += step) {
        const value = alike[i * blocks + j] as number;
        least = Math.min(least, value);
        most = Math.max(most, value - least);
      }
    }
    return most;
  });
}

/**
 * What of the sound can steer something. Each one is measured, never guessed:
 * there is no mood here and no genre.
 */
export const FEATURES = {
  loudness: {
    name: 'Loudness',
    hint: 'How loud the sound is, on a decibel scale.',
    read: (passage) => between(passage.loudness(STEPS)),
  },
  low: {
    name: 'Lows',
    hint: 'Energy below about 260 Hz: bass and kick.',
    read: register(0, 1 / 3),
  },
  middle: {
    name: 'Middles',
    hint: 'Energy from about 260 to 2100 Hz: voices and most instruments.',
    read: register(1 / 3, 2 / 3),
  },
  high: {
    name: 'Highs',
    hint: 'Energy above about 2100 Hz: cymbals, breath and consonants.',
    read: register(2 / 3, 1),
  },
  brightness: {
    name: 'Brightness',
    hint: 'Where the middle of the energy lies, from dull to bright.',
    read: (passage) => between(spread(passage.track(passage.map.centroid, STEPS))),
  },
  change: {
    name: 'Change',
    hint: 'How much the sound differs from the moment before.',
    read: (passage) => between(spread(passage.track(passage.map.flux, STEPS))),
  },
  attacks: {
    name: 'Attacks',
    hint: 'How many attacks there are around a moment, and how strong.',
    read: (passage) => {
      const hits = new Float32Array(STEPS);
      for (const { time, strength } of passage.onsets()) {
        const at = Math.min(STEPS - 1, Math.floor(time * STEPS));
        (hits[at] as number) += strength;
      }
      const blurred = smooth(hits, STEPS, 1, STEPS * 0.012);
      const most = blurred.reduce((a, b) => Math.max(a, b), 0);
      return between(most > 0 ? blurred.map((value) => value / most) : blurred);
    },
  },
  width: {
    name: 'Stereo width',
    hint: 'How much left and right differ. Mono is zero.',
    read: (passage) =>
      between(passage.track(passage.map.correlation, STEPS).map((v) => Math.min(1, 1 - v))),
  },
  balance: {
    name: 'Stereo balance',
    hint: 'Left is zero, centre is a half, right is one.',
    read: (passage) =>
      between(passage.track(passage.map.balance, STEPS).map((value) => (value + 1) / 2)),
  },
  noisiness: {
    name: 'Noise',
    hint: 'From pitched sound at zero to hiss, breath and cymbals at one.',
    read: (passage) => {
      const { noisiness } = passage.map;
      if (!noisiness) return () => 0;
      // Pauses hold nothing but the hiss of the recording. It fades out from 24 to 48 dB down.
      const loud = passage.loudness(STEPS);
      const track = passage.track(noisiness, STEPS);
      return between(track.map((value, i) => value * Math.min(1, 2 * (loud[i] as number))));
    },
  },
  repetition: {
    name: 'Repetition',
    hint: 'How surely a moment comes back later, or was heard before. What never returns is zero.',
    read: (passage) => between(repetition(passage)),
  },
  progress: {
    name: 'Time',
    hint: 'Rises evenly from start to end.',
    read: () => (time) => Math.max(0, Math.min(1, time)),
  },
} as const satisfies Record<string, Feature>;

export type FeatureId = keyof typeof FEATURES;
export const FEATURE_IDS = Object.keys(FEATURES) as FeatureId[];
