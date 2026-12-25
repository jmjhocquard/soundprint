/**
 * Everything the artwork can read about a sound. All times are shares of the
 * whole file, from 0 to 1. The map is a few megabytes at most, whatever the
 * length of the file, and is all that outlives the import.
 */

export const COLUMNS = 2048;
export const BANDS = 96;
export const LOWEST_HZ = 32.7;
export const HIGHEST_HZ = 16_744;
/** Decibels below the loudest moment of the file that still print. */
export const DEPTH_DB = 66;

export const FIGURES = 128;
export const FIGURE_POINTS = 1024;

export interface Onset {
  time: number;
  /** 0 to 1 against the strongest onset. */
  strength: number;
  /** Centre of its energy on the band scale, 0 low to 1 high. */
  pitch: number;
  /** -1 left to 1 right. */
  pan: number;
}

/**
 * Whether two maps can be of the same sound. Browsers decode the same file
 * with small differences, so they are never quite equal.
 */
export function alike(a: SoundMap, b: SoundMap): boolean {
  if (Math.abs(a.duration - b.duration) > Math.max(0.2, b.duration * 0.01)) return false;
  const near = (one: Float32Array, other: Float32Array, limit: number) => {
    if (one.length !== other.length) return false;
    let sum = 0;
    for (let i = 0; i < one.length; i++) {
      sum += Math.abs((one[i] as number) - (other[i] as number));
    }
    return sum / one.length <= limit;
  };
  return near(a.rmsEnvelope, b.rmsEnvelope, 0.02) && near(a.spectrum, b.spectrum, 0.05);
}

export interface SoundMap {
  frames: number;
  channels: number;
  /** Seconds. */
  duration: number;
  /** Largest absolute sample in any channel, linear full scale. */
  peak: number;
  /** Over all channels, linear full scale. */
  rms: number;

  /** COLUMNS values each, linear full scale. */
  peakEnvelope: Float32Array;
  rmsEnvelope: Float32Array;

  /** COLUMNS x BANDS, row by column. 0 is DEPTH_DB below the loudest cell, 1 is the loudest. */
  spectrum: Float32Array;
  /** Centre of the energy on the band scale, 0 to 1. */
  centroid: Float32Array;
  /** Spectral change, 0 to 1 against the largest in the file. */
  flux: Float32Array;
  /** COLUMNS x 12, C first. Each column sums to its level, 0 to 1. */
  chroma: Float32Array;
  /** Between the first two channels, -1 opposite to 1 identical. Mono is 1. */
  correlation: Float32Array;
  /** -1 left to 1 right. Mono is 0. */
  balance: Float32Array;
  /** 0 for pitched sound, 1 for noise. Maps made by hand may leave it out. */
  noisiness?: Float32Array;

  onsets: Onset[];
  /** Null when no steady pulse stands out. */
  tempo: { bpm: number; confidence: number } | null;
  /** Section starts, first 0, last 1. */
  sections: number[];

  /** FIGURES short passages of FIGURE_POINTS left and right pairs, evenly spread, linear. */
  figures: Float32Array;
  /** Changes with the sound and nothing else. Seeds every random choice. */
  seed: number;
}

export function toDecibels(linear: number): number {
  return linear > 0 ? 20 * Math.log10(linear) : Number.NEGATIVE_INFINITY;
}
