import FFT from 'fft.js';
import {
  BANDS,
  COLUMNS,
  DEPTH_DB,
  FIGURE_POINTS,
  FIGURES,
  HIGHEST_HZ,
  LOWEST_HZ,
  type SoundMap,
} from './soundmap.ts';
import { findOnsets, findSections, findTempo, LEAST_CHANGE } from './structure.ts';

/** Long window for pitch, short window for time. */
const LONG = 4096;
const SHORT = 1024;
const MAX_HOP = 512;
/** Spectral change is measured over about this long, however short the file. */
const FLUX_SECONDS = 0.0116;
const FLUX_BANDS = 40;
/** Compression for spectral change. Quiet attacks count, noise floors do not. */
const FLUX_GAIN = 1000;
/**
 * -24 dBFS. Files that peak below it are lifted before their attacks are
 * looked for, because the compression above would take them for a noise floor.
 * Louder files are left alone, since 1.x sheets were drawn from what it found.
 */
const QUIET_PEAK = 1 / 16;
/** From about C3, below which the peaks of neighbouring notes run into each other. */
const CHROMA_RANGE = [127, 5000] as const;
/**
 * Noise is told from pitch in half octaves, from the lowest that spans enough
 * FFT bins for that up to where compressed files are often cut off.
 */
const NOISE_LOWEST_HZ = 256;
const NOISE_BANDS = 11;
/** Geometric over arithmetic mean of the bins of white noise, exp(-0.5772). */
const NOISE_FLATNESS = 0.5615;

export class EmptyAudioError extends Error {
  override name = 'EmptyAudioError';
}

interface BandWeights {
  first: number;
  weights: Float64Array;
}

/**
 * Measures PCM that arrives in chunks, so a long file never has to be copied
 * whole. Channels are never added together as signals, because opposite phases
 * would cancel. Spectra add their power instead.
 */
export class Extractor {
  readonly #frames: number;
  readonly #channels: number;
  readonly #rate: number;
  readonly #hop: number;
  readonly #hops: number;
  readonly #longEvery: number;

  #hold: Float32Array[];
  /** Absolute index of the first held sample. */
  #holdStart: number;
  #received = 0;
  #nextHop = 0;

  #peak = 0;
  readonly #colPeak = new Float32Array(COLUMNS);
  readonly #colEnergy = new Float64Array(COLUMNS);
  readonly #colCount = new Float64Array(COLUMNS);
  readonly #colLeft = new Float64Array(COLUMNS);
  readonly #colRight = new Float64Array(COLUMNS);
  readonly #colCross = new Float64Array(COLUMNS);
  readonly #colPower = new Float64Array(COLUMNS * BANDS);
  readonly #colChroma = new Float64Array(COLUMNS * 12);
  readonly #colNoise = new Float64Array(COLUMNS);
  readonly #colLong = new Float64Array(COLUMNS);
  readonly #figures = new Float32Array(FIGURES * FIGURE_POINTS * 2);
  readonly #figureStep: number;

  readonly #long = new Spectrum(LONG);
  readonly #short = new Spectrum(SHORT);
  readonly #bands: BandWeights[];
  readonly #fluxBands: BandWeights[];
  readonly #noiseEdges: number[];
  readonly #fluxLevels: Float32Array[] = [];
  /** Band amplitudes of every hop, kept only while the file may still turn out to be quiet. */
  #amplitudes: Float32Array[] | null = [];
  readonly #fluxLag: number;
  readonly #novelty: Float32Array;
  readonly #hopPitch: Float32Array;
  readonly #hopPan: Float32Array;

  constructor(frames: number, channels: number, rate: number) {
    if (!(frames > 0) || !(channels > 0)) throw new EmptyAudioError('The audio has no samples.');
    if (!(rate > 0)) throw new RangeError('Sample rate must be positive.');
    this.#frames = frames;
    this.#channels = channels;
    this.#rate = rate;
    this.#hop = Math.min(MAX_HOP, Math.max(1, Math.floor(frames / COLUMNS)));
    this.#hops = Math.ceil(frames / this.#hop);
    this.#longEvery = Math.min(3, Math.max(1, Math.floor(frames / COLUMNS / this.#hop)));
    this.#hold = Array.from({ length: channels }, () => new Float32Array(LONG / 2));
    this.#holdStart = -LONG / 2;
    this.#figureStep = Math.max(
      1,
      Math.min(Math.round(rate / 11_025), Math.floor(frames / FIGURE_POINTS)),
    );

    const edge = (i: number, count: number) => LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ) ** (i / count);
    const cover = (count: number, size: number) =>
      Array.from({ length: count }, (_, i) =>
        coverBins((edge(i, count) * size) / rate, (edge(i + 1, count) * size) / rate, size / 2),
      );
    this.#bands = cover(BANDS, LONG);
    this.#fluxBands = cover(FLUX_BANDS, SHORT);
    this.#noiseEdges = Array.from({ length: NOISE_BANDS + 1 }, (_, i) =>
      Math.min(LONG / 2, Math.ceil((NOISE_LOWEST_HZ * 2 ** (i / 2) * LONG) / rate)),
    );
    this.#fluxLag = Math.max(1, Math.round((FLUX_SECONDS * rate) / this.#hop));
    this.#novelty = new Float32Array(this.#hops);
    this.#hopPitch = new Float32Array(this.#hops);
    this.#hopPan = new Float32Array(this.#hops);
  }

  /** One array per channel, all the same length. Reads them and keeps nothing. */
  push(chunk: readonly Float32Array[]): void {
    const length = chunk[0]?.length ?? 0;
    this.#hold = this.#hold.map((held, c) => {
      const joined = new Float32Array(held.length + length);
      joined.set(held);
      const data = chunk[c];
      if (data) {
        for (let i = 0; i < length; i++) {
          const sample = data[i] as number;
          // Float WAV files can carry NaN or infinity, and damaged ones any number at all.
          joined[held.length + i] = Math.abs(sample) < ABSURD ? sample : 0;
        }
      }
      return joined;
    });
    this.#measureLevels(length);
    this.#captureFigures(length);
    this.#received += length;
    this.#runHops(false);
  }

  finish(): SoundMap {
    // Half a window of silence after the end, to match the one before the start.
    this.#hold = this.#hold.map((held) => {
      const padded = new Float32Array(held.length + LONG);
      padded.set(held);
      return padded;
    });
    this.#runHops(true);
    return this.#assemble();
  }

  #measureLevels(length: number): void {
    const offset = (this.#hold[0]?.length ?? 0) - length;
    const perSample = COLUMNS / this.#frames;
    for (let c = 0; c < this.#channels; c++) {
      const data = this.#hold[c] as Float32Array;
      for (let i = 0; i < length; i++) {
        const column = Math.min(COLUMNS - 1, Math.floor((this.#received + i) * perSample));
        const sample = data[offset + i] as number;
        const size = Math.abs(sample);
        if (size > (this.#colPeak[column] as number)) {
          this.#colPeak[column] = size;
          if (size > this.#peak) this.#peak = size;
        }
        (this.#colEnergy[column] as number) += sample * sample;
        (this.#colCount[column] as number)++;
      }
    }
    if (this.#peak >= QUIET_PEAK) this.#amplitudes = null;
    const left = this.#hold[0] as Float32Array;
    const right = this.#hold[1];
    if (!right) return;
    for (let i = 0; i < length; i++) {
      const column = Math.min(COLUMNS - 1, Math.floor((this.#received + i) * perSample));
      const l = left[offset + i] as number;
      const r = right[offset + i] as number;
      (this.#colLeft[column] as number) += l * l;
      (this.#colRight[column] as number) += r * r;
      (this.#colCross[column] as number) += l * r;
    }
  }

  #captureFigures(length: number): void {
    const offset = (this.#hold[0]?.length ?? 0) - length;
    const left = this.#hold[0] as Float32Array;
    const right = this.#hold[1] ?? left;
    const step = this.#figureStep;
    const span = FIGURE_POINTS * step;
    for (let w = 0; w < FIGURES; w++) {
      const centre = ((w + 0.5) / FIGURES) * this.#frames;
      const start = Math.max(0, Math.min(this.#frames - span, Math.floor(centre - span / 2)));
      const from = Math.max(start, this.#received);
      const to = Math.min(start + span, this.#received + length);
      for (let i = from; i < to; i++) {
        const point = Math.floor((i - start) / step);
        const at = (w * FIGURE_POINTS + point) * 2;
        const read = offset + i - this.#received;
        (this.#figures[at] as number) += (left[read] as number) / step;
        (this.#figures[at + 1] as number) += (right[read] as number) / step;
      }
    }
  }

  #runHops(last: boolean): void {
    const held = this.#hold[0]?.length ?? 0;
    while (this.#nextHop < this.#hops) {
      const centre = this.#nextHop * this.#hop;
      if (!last && centre + LONG / 2 > this.#holdStart + held) break;
      this.#measureHop(this.#nextHop, centre);
      this.#nextHop++;
    }
    const keepFrom = Math.min(this.#nextHop * this.#hop - LONG / 2, this.#holdStart + held);
    const drop = keepFrom - this.#holdStart;
    if (drop > 0) {
      this.#hold = this.#hold.map((data) => data.slice(drop));
      this.#holdStart = keepFrom;
    }
  }

  #measureHop(hop: number, centre: number): void {
    const column = Math.min(COLUMNS - 1, Math.floor((centre * COLUMNS) / this.#frames));

    if (hop % this.#longEvery === 0) {
      const power = this.#long.power(this.#hold, centre - LONG / 2 - this.#holdStart);
      (this.#colLong[column] as number)++;
      for (let b = 0; b < BANDS; b++) {
        (this.#colPower[column * BANDS + b] as number) += weigh(
          power,
          this.#bands[b] as BandWeights,
        );
      }
      this.#addPitches(power, column);
      (this.#colNoise[column] as number) += this.#noiseShare(power);
    }

    const power = this.#short.power(this.#hold, centre - SHORT / 2 - this.#holdStart);
    const amplitudes = this.#fluxBands.map((band) => Math.sqrt(weigh(power, band)));
    this.#amplitudes?.push(Float32Array.from(amplitudes));
    this.#compare(hop, amplitudes, FLUX_GAIN);

    const left = this.#hold[0] as Float32Array;
    const right = this.#hold[1];
    if (right) {
      const from = centre - this.#holdStart;
      let l = 0;
      let r = 0;
      for (let i = from; i < from + SHORT / 2; i++) {
        l += (left[i] ?? 0) ** 2;
        r += (right[i] ?? 0) ** 2;
      }
      this.#hopPan[hop] = l + r > 0 ? (r - l) / (l + r) : 0;
    }
  }

  /** How much louder each band is than it was a moment ago. Hops have to come in order. */
  #compare(hop: number, amplitudes: ArrayLike<number>, gain: number): void {
    const levels = new Float32Array(FLUX_BANDS);
    let rising = 0;
    let risingPitch = 0;
    const before = this.#fluxLevels[hop % this.#fluxLag] ?? new Float32Array(FLUX_BANDS);
    for (let b = 0; b < FLUX_BANDS; b++) {
      levels[b] = Math.log1p(gain * (amplitudes[b] as number));
      // Comparing with the louder neighbours before ignores vibrato and slides.
      const past = Math.max(
        before[b] as number,
        b > 0 ? (before[b - 1] as number) : 0,
        b < FLUX_BANDS - 1 ? (before[b + 1] as number) : 0,
      );
      const rise = Math.max(0, (levels[b] as number) - past);
      rising += rise;
      risingPitch += rise * ((b + 0.5) / FLUX_BANDS);
    }
    this.#fluxLevels[hop % this.#fluxLag] = levels;
    // Where the file stops mid-sound, the cut itself would pass for an attack.
    const cut = hop >= this.#fluxLag && hop * this.#hop + SHORT / 2 > this.#frames;
    this.#novelty[hop] = cut ? 0 : rising / FLUX_BANDS;
    this.#hopPitch[hop] = rising > 0 ? risingPitch / rising : 0.5;
  }

  /**
   * Compares the hops of a quiet file again, now that its peak is known. The
   * lift grows from nothing at the limit until, 12 dB below it, the file is
   * read as if it peaked at full scale.
   */
  #liftQuiet(): void {
    if (!this.#amplitudes || this.#peak === 0) return;
    const lift = Math.min(1 / this.#peak, (QUIET_PEAK / this.#peak) ** 3);
    this.#fluxLevels.length = 0;
    this.#amplitudes.forEach((amplitudes, hop) => {
      this.#compare(hop, amplitudes, FLUX_GAIN * lift);
    });
    this.#amplitudes = null;
  }

  /**
   * How much of a spectrum is noise, 0 to 1. The bins of a noise are all of
   * about one size, while a pitch leaves most of them empty. Bands are weighed
   * by amplitude, and what lies below them counts as pitch.
   */
  #noiseShare(power: Float64Array): number {
    const edges = this.#noiseEdges;
    let below = 0;
    for (let bin = 1; bin < (edges[0] as number); bin++) below += power[bin] as number;
    let total = Math.sqrt(below);
    let noise = 0;
    for (let b = 0; b < NOISE_BANDS; b++) {
      const [from, to] = [edges[b] as number, edges[b + 1] as number];
      let sum = 0;
      let logs = 0;
      for (let bin = from; bin < to; bin++) {
        const value = power[bin] as number;
        sum += value;
        logs += Math.log(value + Number.MIN_VALUE);
      }
      if (!(sum > 0)) continue;
      const amplitude = Math.sqrt(sum);
      const flatness = (Math.exp(logs / (to - from)) * (to - from)) / sum;
      noise += amplitude * Math.min(1, flatness / NOISE_FLATNESS);
      total += amplitude;
    }
    return total > 0 ? noise / total : 0;
  }

  /**
   * Adds each spectral peak to its pitch class. Low notes are closer together
   * than FFT bins are, so the true frequency is read from the shape of the peak.
   */
  #addPitches(power: Float64Array, column: number): void {
    const toHz = this.#rate / LONG;
    const end = Math.min(LONG / 2 - 2, Math.ceil(CHROMA_RANGE[1] / toHz) + 1);
    for (let bin = Math.max(2, Math.floor(CHROMA_RANGE[0] / toHz) - 1); bin <= end; bin++) {
      const middle = power[bin] as number;
      const [below, above] = [power[bin - 1] as number, power[bin + 1] as number];
      if (!(middle > below && middle >= above && below > 0 && above > 0)) continue;
      const [a, b, c] = [Math.log(below), Math.log(middle), Math.log(above)];
      const hz = (bin + (a - c) / (2 * (a - 2 * b + c))) * toHz;
      if (hz < CHROMA_RANGE[0] || hz > CHROMA_RANGE[1]) continue;
      const pitch = (Math.round(69 + 12 * Math.log2(hz / 440)) + 120) % 12;
      (this.#colChroma[column * 12 + pitch] as number) += below + middle + above;
    }
  }

  /**
   * Before the file there was silence, so sound at its very start is an attack.
   * A file cut out of running music would make that jump far larger than any
   * real attack, so it counts at most as much as the largest one after it.
   * A single struck note has none after it, and keeps its own.
   */
  #levelOpening(): void {
    const opening = this.#novelty.subarray(0, this.#fluxLag);
    const rest = this.#novelty.subarray(this.#fluxLag).reduce((a, b) => Math.max(a, b), 0);
    const most = opening.reduce((a, b) => Math.max(a, b), 0);
    if (rest < LEAST_CHANGE || most <= rest) return;
    for (let i = 0; i < opening.length; i++) (opening[i] as number) *= rest / most;
  }

  #assemble(): SoundMap {
    this.#liftQuiet();
    this.#levelOpening();
    const { spectrum, centroid } = this.#levels();
    const chroma = this.#chroma();
    fillGaps(this.#colPeak, this.#colCount, 1);

    let energy = 0;
    let count = 0;
    const rmsEnvelope = new Float32Array(COLUMNS);
    const correlation = new Float32Array(COLUMNS).fill(1);
    const balance = new Float32Array(COLUMNS);
    for (let c = 0; c < COLUMNS; c++) {
      energy += this.#colEnergy[c] as number;
      count += this.#colCount[c] as number;
      if (this.#colCount[c]) {
        rmsEnvelope[c] = Math.sqrt((this.#colEnergy[c] as number) / (this.#colCount[c] as number));
      }
      const l = this.#colLeft[c] as number;
      const r = this.#colRight[c] as number;
      if (this.#channels > 1) {
        const both = Math.sqrt(l * r);
        correlation[c] =
          both > 1e-12 ? clamp((this.#colCross[c] as number) / both, -1, 1) : l + r > 0 ? 0 : 1;
        balance[c] = l + r > 0 ? (r - l) / (l + r) : 0;
      }
    }
    fillGaps(rmsEnvelope, this.#colCount, 1);

    const hopsPerSecond = this.#rate / this.#hop;
    const duration = this.#frames / this.#rate;
    const onsets = findOnsets(this.#novelty, hopsPerSecond).map(({ hop, strength }) => ({
      time: Math.min(1, (hop * this.#hop) / this.#frames),
      strength,
      pitch: this.#hopPitch[hop] as number,
      pan: this.#hopPan[hop] as number,
    }));

    return {
      frames: this.#frames,
      channels: this.#channels,
      duration,
      peak: this.#peak,
      rms: count > 0 ? Math.sqrt(energy / count) : 0,
      peakEnvelope: this.#colPeak,
      rmsEnvelope,
      spectrum,
      centroid,
      flux: this.#flux(),
      chroma,
      correlation,
      balance,
      noisiness: this.#noisiness(),
      onsets,
      tempo: findTempo(this.#novelty, hopsPerSecond, onsets.length),
      sections: findSections(spectrum, chroma, duration),
      figures: this.#figures,
      seed: hash(spectrum),
    };
  }

  /** Decibels against the loudest cell, so a quiet recording still fills the sheet. */
  #levels() {
    const spectrum = new Float32Array(COLUMNS * BANDS);
    const centroid = new Float32Array(COLUMNS).fill(0.5);
    let loudest = 0;
    for (let c = 0; c < COLUMNS; c++) {
      const count = this.#colLong[c] as number;
      if (!count) continue;
      for (let b = 0; b < BANDS; b++) {
        const power = (this.#colPower[c * BANDS + b] as number) / count;
        this.#colPower[c * BANDS + b] = power;
        loudest = Math.max(loudest, power);
      }
    }
    for (let c = 0; c < COLUMNS; c++) {
      let sum = 0;
      let total = 0;
      for (let b = 0; b < BANDS; b++) {
        const power = this.#colPower[c * BANDS + b] as number;
        const level = power > 0 ? 1 + (10 * Math.log10(power / loudest)) / DEPTH_DB : 0;
        spectrum[c * BANDS + b] = clamp(level, 0, 1);
        // Amplitude, so one loud bass note does not hide everything above it.
        const amplitude = Math.sqrt(power);
        sum += amplitude * ((b + 0.5) / BANDS);
        total += amplitude;
      }
      if (total > 0) centroid[c] = sum / total;
    }
    fillGaps(spectrum, this.#colLong, BANDS);
    fillGaps(centroid, this.#colLong, 1);
    return { spectrum, centroid };
  }

  #chroma(): Float32Array {
    const chroma = new Float32Array(COLUMNS * 12);
    let loudest = 0;
    for (let c = 0; c < COLUMNS; c++) {
      const count = this.#colLong[c] as number;
      if (!count) continue;
      for (let p = 0; p < 12; p++) {
        const amplitude = Math.sqrt((this.#colChroma[c * 12 + p] as number) / count);
        chroma[c * 12 + p] = amplitude;
        loudest = Math.max(loudest, amplitude);
      }
    }
    if (loudest > 0) for (let i = 0; i < chroma.length; i++) (chroma[i] as number) /= loudest;
    fillGaps(chroma, this.#colLong, 12);
    return chroma;
  }

  #noisiness(): Float32Array {
    const noisiness = Float32Array.from(this.#colNoise, (sum, c) => {
      const count = this.#colLong[c] as number;
      return count ? sum / count : 0;
    });
    fillGaps(noisiness, this.#colLong, 1);
    return noisiness;
  }

  #flux(): Float32Array {
    const flux = new Float32Array(COLUMNS);
    let most = 0;
    this.#novelty.forEach((value, hop) => {
      const column = Math.min(COLUMNS - 1, Math.floor((hop * this.#hop * COLUMNS) / this.#frames));
      flux[column] = Math.max(flux[column] as number, value);
      most = Math.max(most, value);
    });
    if (most > 0) for (let c = 0; c < COLUMNS; c++) (flux[c] as number) /= most;
    return flux;
  }
}

/** Measures whole channels at once. The import path streams the same steps. */
/** Far over the largest whole number that a sample can be. Some programs write those as they are. */
const ABSURD = 1e10;

export function extract(channels: readonly Float32Array[], rate: number): SoundMap {
  const frames = channels.reduce((most, data) => Math.max(most, data.length), 0);
  const extractor = new Extractor(frames, channels.length, rate);
  const size = 1 << 16;
  for (let start = 0; start < frames; start += size) {
    const length = Math.min(size, frames - start);
    extractor.push(
      channels.map((data) => {
        const part = new Float32Array(length);
        part.set(data.subarray(start, start + length));
        return part;
      }),
    );
  }
  return extractor.finish();
}

/** Power spectrum summed over channels. */
class Spectrum {
  readonly #size: number;
  readonly #fft: FFT;
  readonly #window: Float64Array;
  readonly #input: Float64Array;
  readonly #output: Float64Array;
  readonly #power: Float64Array;

  constructor(size: number) {
    this.#size = size;
    this.#fft = new FFT(size);
    // Hann, scaled so a full-scale sine reads as amplitude 1.
    this.#window = Float64Array.from(
      { length: size },
      (_, i) => ((1 - Math.cos((2 * Math.PI * i) / size)) / size) * 2,
    );
    this.#input = new Float64Array(size * 2);
    this.#output = new Float64Array(size * 2);
    this.#power = new Float64Array(size / 2);
  }

  power(channels: readonly Float32Array[], start: number): Float64Array {
    const size = this.#size;
    const power = this.#power.fill(0);
    // Two real channels fit one complex transform. For Z = L + iR,
    // |Z[k]|^2 + |Z[-k]|^2 = 2 (|L[k]|^2 + |R[k]|^2), so no phase can cancel.
    for (let c = 0; c < channels.length; c += 2) {
      const real = channels[c] as Float32Array;
      const imaginary = channels[c + 1];
      for (let i = 0; i < size; i++) {
        const gain = this.#window[i] as number;
        this.#input[i * 2] = (real[start + i] ?? 0) * gain;
        this.#input[i * 2 + 1] = imaginary ? (imaginary[start + i] ?? 0) * gain : 0;
      }
      this.#fft.transform(this.#output, this.#input);
      const out = this.#output;
      for (let k = 1; k < size / 2; k++) {
        const a = k * 2;
        const b = (size - k) * 2;
        (power[k] as number) +=
          ((out[a] as number) ** 2 +
            (out[a + 1] as number) ** 2 +
            (out[b] as number) ** 2 +
            (out[b + 1] as number) ** 2) /
          2;
      }
    }
    for (let k = 0; k < power.length; k++) (power[k] as number) /= channels.length;
    return power;
  }
}

/** Shares of each FFT bin that fall between two edges, both given in bins. */
function coverBins(from: number, to: number, bins: number): BandWeights {
  const first = Math.max(1, Math.floor(from + 0.5));
  const last = Math.min(bins - 1, Math.floor(to + 0.5));
  const weights = new Float64Array(Math.max(0, last - first + 1));
  for (let bin = first; bin <= last; bin++) {
    weights[bin - first] = Math.max(0, Math.min(to, bin + 0.5) - Math.max(from, bin - 0.5));
  }
  return { first, weights };
}

function weigh(power: Float64Array, { first, weights }: BandWeights): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) {
    sum += (power[first + i] as number) * (weights[i] as number);
  }
  return sum;
}

/** Very short clips leave columns with nothing in them. They repeat the one before. */
function fillGaps(values: Float32Array, counts: Float64Array, stride: number): void {
  for (let c = 1; c < COLUMNS; c++) {
    if (counts[c]) continue;
    values.copyWithin(c * stride, (c - 1) * stride, c * stride);
  }
}

const SEED_COLUMNS = 8;
const SEED_BANDS = 4;

/**
 * FNV-1a over a few broad averages. Browsers decode compressed files slightly
 * differently, and averages rarely round differently for it, though they can.
 */
function hash(spectrum: Float32Array): number {
  const sums = new Float64Array(SEED_COLUMNS * SEED_BANDS);
  spectrum.forEach((value, i) => {
    const column = Math.floor((Math.floor(i / BANDS) * SEED_COLUMNS) / COLUMNS);
    const band = Math.floor(((i % BANDS) * SEED_BANDS) / BANDS);
    (sums[column * SEED_BANDS + band] as number) += value;
  });
  const each = spectrum.length / sums.length;
  let state = 0x811c9dc5;
  for (const sum of sums) state = Math.imul(state ^ Math.round((sum / each) * 64), 0x01000193);
  return state >>> 0;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
