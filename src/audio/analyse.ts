/**
 * Pure PCM analysis. No Web Audio types here, so every rule can be tested
 * against plain arrays.
 *
 * Channels are never summed as signals, because opposite phases would cancel.
 * Peak takes the largest absolute sample in any channel. RMS averages energy
 * (squared samples) over all channels.
 */

/** 2^8 x 3^2 x 5. Every bin count the layouts use divides it, so rebinning is exact. */
export const BASE_BINS = 11_520;

export interface Envelope {
  /** Largest absolute sample in each bin, linear full scale. */
  peak: Float64Array;
  /** Root mean square of each bin, linear full scale. */
  rms: Float64Array;
}

export interface Analysis {
  frames: number;
  channels: number;
  /** Rate of the samples that were measured. Decoding may have resampled the file. */
  sampleRate: number;
  /** Seconds. */
  duration: number;
  /** Largest absolute sample in the file, linear. */
  peak: number;
  /** RMS over the whole file, linear. */
  rms: number;
  basePeak: Float64Array;
  baseEnergy: Float64Array;
  baseCount: Float64Array;
}

export class EmptyAudioError extends Error {
  override name = 'EmptyAudioError';
}

/** Runs the analysis in slices. Yields progress from 0 to 1. */
export function* analyseInSteps(
  channels: readonly Float32Array[],
  sampleRate: number,
  binsPerStep = 256,
): Generator<number, Analysis, void> {
  const frames = channels.reduce((most, data) => Math.max(most, data.length), 0);
  if (frames === 0) throw new EmptyAudioError('The audio has no samples.');
  if (!(sampleRate > 0)) throw new RangeError('Sample rate must be positive.');

  const basePeak = new Float64Array(BASE_BINS);
  const baseEnergy = new Float64Array(BASE_BINS);
  const baseCount = new Float64Array(BASE_BINS);

  // Short clips count samples in more than one bin, so the file total is kept apart.
  let fileEnergy = 0;
  let counted = 0;

  for (let bin = 0; bin < BASE_BINS; bin++) {
    // Clips shorter than BASE_BINS repeat samples rather than leave holes.
    const start = Math.floor((bin * frames) / BASE_BINS);
    const end = Math.max(start + 1, Math.floor(((bin + 1) * frames) / BASE_BINS));
    let peak = 0;
    let energy = 0;
    for (const data of channels) {
      for (let i = start; i < end; i++) {
        const sample = data[i] ?? 0;
        // Float WAV files can legally carry NaN or infinity. Read them as silence.
        if (!Number.isFinite(sample)) continue;
        const size = Math.abs(sample);
        if (size > peak) peak = size;
        energy += sample * sample;
        if (i >= counted) fileEnergy += sample * sample;
      }
    }
    counted = Math.max(counted, end);
    basePeak[bin] = peak;
    baseEnergy[bin] = energy;
    baseCount[bin] = (end - start) * channels.length;
    if ((bin + 1) % binsPerStep === 0) yield (bin + 1) / BASE_BINS;
  }

  return {
    frames,
    channels: channels.length,
    sampleRate,
    duration: frames / sampleRate,
    peak: basePeak.reduce((most, value) => Math.max(most, value), 0),
    rms: Math.sqrt(fileEnergy / (frames * channels.length)),
    basePeak,
    baseEnergy,
    baseCount,
  };
}

export function analyse(channels: readonly Float32Array[], sampleRate: number): Analysis {
  const steps = analyseInSteps(channels, sampleRate);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** Merges base bins into `bins` equal bins. `bins` must divide BASE_BINS. */
export function envelope(analysis: Analysis, bins: number): Envelope {
  const span = BASE_BINS / bins;
  if (!Number.isInteger(span)) throw new RangeError(`${bins} does not divide ${BASE_BINS}.`);
  const peak = new Float64Array(bins);
  const rms = new Float64Array(bins);
  for (let bin = 0; bin < bins; bin++) {
    let most = 0;
    let energy = 0;
    let count = 0;
    for (let i = bin * span; i < (bin + 1) * span; i++) {
      most = Math.max(most, analysis.basePeak[i] ?? 0);
      energy += analysis.baseEnergy[i] ?? 0;
      count += analysis.baseCount[i] ?? 0;
    }
    peak[bin] = most;
    rms[bin] = Math.sqrt(energy / count);
  }
  return { peak, rms };
}

export function toDecibels(linear: number): number {
  return linear > 0 ? 20 * Math.log10(linear) : Number.NEGATIVE_INFINITY;
}
