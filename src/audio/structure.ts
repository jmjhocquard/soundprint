import { BANDS, COLUMNS } from './soundmap.ts';

/** Two attacks closer than this read as one. */
const MIN_GAP_SECONDS = 0.05;
/** Attacks with silence before them measure from 0.3 when soft to 3 when hard, slow swells below 0.2. */
export const LEAST_CHANGE = 0.25;

/**
 * Peaks in spectral change that stand clear of their surroundings: the largest
 * within 30 ms, and well above a running median. Loud noise is never still, so
 * its median is high and its own flicker does not count. Hits buried in noise
 * as loud as they are get lost with it.
 */
export function findOnsets(
  novelty: Float32Array,
  hopsPerSecond: number,
): { hop: number; strength: number }[] {
  const strongest = novelty.reduce((most, value) => Math.max(most, value), 0);
  if (strongest < LEAST_CHANGE) return [];
  const near = Math.max(1, Math.round(0.03 * hopsPerSecond));
  const around = Math.max(2, Math.round(0.12 * hopsPerSecond));
  const gap = Math.max(1, Math.round(MIN_GAP_SECONDS * hopsPerSecond));
  const stride = Math.max(1, Math.floor(around / 12));

  const found: { hop: number; strength: number }[] = [];
  for (let i = 0; i < novelty.length; i++) {
    const value = novelty[i] as number;
    if (value < Math.max(LEAST_CHANGE, 0.06 * strongest)) continue;
    let highest = true;
    for (let j = Math.max(0, i - near); j <= Math.min(novelty.length - 1, i + near); j++) {
      const other = novelty[j] as number;
      if (other > value || (other === value && j < i)) {
        highest = false;
        break;
      }
    }
    if (!highest) continue;
    const window: number[] = [];
    for (let j = i - around; j <= i + around; j += stride) window.push(novelty[j] ?? 0);
    window.sort((a, b) => a - b);
    const median = window[window.length >> 1] as number;
    if (value < median * 4 + Math.max(LEAST_CHANGE, 0.05 * strongest)) continue;
    const last = found.at(-1);
    if (last && i - last.hop < gap) {
      if (value / strongest > last.strength) found[found.length - 1] = at(i, value / strongest);
      continue;
    }
    found.push(at(i, value / strongest));
  }
  return found;
}

const at = (hop: number, strength: number) => ({ hop, strength });

const SLOWEST_BPM = 60;
const FASTEST_BPM = 190;

/**
 * Autocorrelation of spectral change, weighted towards 120 BPM. Half and double
 * time are a matter of opinion, so this can land on either. Returns null unless
 * the pulse repeats clearly and there is enough sound to judge.
 */
export function findTempo(
  novelty: Float32Array,
  hopsPerSecond: number,
  onsets: number,
): { bpm: number; confidence: number } | null {
  const seconds = novelty.length / hopsPerSecond;
  if (seconds < 6 || onsets < 8) return null;

  // About 100 values a second is plenty, and keeps long files quick.
  const every = Math.max(1, Math.round(hopsPerSecond / 100));
  const rate = hopsPerSecond / every;
  const length = Math.floor(novelty.length / every);
  const values = new Float64Array(length);
  let mean = 0;
  for (let i = 0; i < length; i++) {
    let most = 0;
    for (let j = 0; j < every; j++) most = Math.max(most, novelty[i * every + j] as number);
    values[i] = most;
    mean += most / length;
  }
  for (let i = 0; i < length; i++) (values[i] as number) -= mean;

  const correlate = (lag: number) => {
    let sum = 0;
    for (let i = lag; i < length; i++) sum += (values[i] as number) * (values[i - lag] as number);
    return sum / (length - lag);
  };
  const power = correlate(0);
  if (!(power > 0)) return null;
  const shortest = Math.floor((60 / FASTEST_BPM) * rate);
  const longest = Math.ceil((60 / SLOWEST_BPM) * rate);
  const table = new Float64Array(longest * 2 + 2);
  for (let lag = shortest - 1; lag < table.length; lag++) table[lag] = correlate(lag) / power;

  let best = 0;
  let bestScore = 0;
  for (let lag = shortest; lag <= longest; lag++) {
    const bpm = (60 * rate) / lag;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.7) ** 2);
    // A true beat also repeats at twice its length.
    const score = ((table[lag] as number) + 0.5 * (table[lag * 2] as number)) * prior;
    if (score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  if (!best) return null;
  const confidence = Math.max(0, Math.min(1, table[best] as number));
  if (confidence < 0.3) return null;
  // Vibrato and breath repeat as well. A weak pulse has to be struck now and then.
  const beats = (seconds * rate) / best;
  if (confidence < 0.4 && onsets < beats / 4) return null;
  // Parabola through the peak, for a tempo finer than one step.
  const [a, b, c] = [table[best - 1], table[best], table[best + 1]] as [number, number, number];
  const bend = a - 2 * b + c;
  const shift = bend < 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * bend))) : 0;
  return { bpm: (60 * rate) / refine(best + shift, correlate, length), confidence };
}

/**
 * A steady pulse also lines up with itself many beats later, where the same
 * error in the beat adds up. Follows it out in doubling steps, and stops as
 * soon as a step no longer has a clear peak near where it should be.
 */
function refine(beat: number, correlate: (lag: number) => number, length: number): number {
  let refined = beat;
  for (let beats = 2; beats <= 32 && beats * beat < length / 2; beats *= 2) {
    const middle = Math.round(refined * beats);
    const values = [-2, -1, 0, 1, 2].map((step) => correlate(middle + step));
    const peak = values.indexOf(Math.max(...values));
    if (peak === 0 || peak === 4 || !((values[peak] as number) > 0)) break;
    const [a, b, c] = values.slice(peak - 1, peak + 2) as [number, number, number];
    const bend = a - 2 * b + c;
    refined = (middle + peak - 2 + (bend < 0 ? (a - c) / (2 * bend) : 0)) / beats;
  }
  return refined;
}

/** Blocks the file is cut into when looking for sections. */
const BLOCKS = 256;
const FEATURE_BANDS = 16;

/**
 * Finds where the sound changes character, by sliding a checkerboard along the
 * diagonal of its self-similarity (Foote, 2000). Sustained or looped music may
 * give few boundaries or none.
 */
export function findSections(
  spectrum: Float32Array,
  chroma: Float32Array,
  duration: number,
): number[] {
  if (duration < 4) return [0, 1];
  const similar = similarity(spectrum, chroma, BLOCKS, 0, 1);

  // Around eight seconds of context on each side, but always a fair share of the file.
  const reach = Math.max(8, Math.min(BLOCKS / 8, Math.round((8 / duration) * BLOCKS)));
  const novelty = new Float64Array(BLOCKS);
  for (let i = 0; i < BLOCKS; i++) {
    let sum = 0;
    let total = 0;
    for (let y = -reach; y < reach; y++) {
      for (let x = -reach; x < reach; x++) {
        const row = i + y;
        const col = i + x;
        if (row < 0 || col < 0 || row >= BLOCKS || col >= BLOCKS) continue;
        const weight = Math.exp(-2 * (((y + 0.5) / reach) ** 2 + ((x + 0.5) / reach) ** 2));
        sum += (y < 0 === x < 0 ? 1 : -1) * weight * (similar[row * BLOCKS + col] as number);
        total += weight;
      }
    }
    novelty[i] = sum / total;
  }
  const mean = novelty.reduce((a, b) => a + b, 0) / BLOCKS;
  const spread = Math.sqrt(novelty.reduce((a, b) => a + (b - mean) ** 2, 0) / BLOCKS);
  const floor = Math.max(0.012, mean + 0.6 * spread);

  const peaks: { block: number; height: number }[] = [];
  const apart = Math.max(5, Math.round(reach * 0.6));
  for (let i = apart; i < BLOCKS - apart; i++) {
    const height = novelty[i] as number;
    if (height < floor) continue;
    let highest = true;
    for (let j = i - apart; j <= i + apart; j++) {
      const other = novelty[j] ?? 0;
      if (other > height || (other === height && j < i)) highest = false;
    }
    if (highest) peaks.push({ block: i, height });
  }
  const kept = peaks
    .sort((a, b) => b.height - a.height)
    .slice(0, 11)
    .map(({ block }) => block / BLOCKS)
    .sort((a, b) => a - b);
  return [0, ...kept, 1];
}

/**
 * How alike every pair of moments is, 0 to 1, from their spectral shape,
 * loudness and pitch classes.
 */
export function similarity(
  spectrum: Float32Array,
  chroma: Float32Array,
  blocks: number,
  from: number,
  to: number,
): Float32Array {
  const size = FEATURE_BANDS + 12;
  const features = new Float64Array(blocks * size);
  for (let block = 0; block < blocks; block++) {
    const start = Math.floor((from + ((to - from) * block) / blocks) * COLUMNS);
    const end = Math.max(
      start + 1,
      Math.floor((from + ((to - from) * (block + 1)) / blocks) * COLUMNS),
    );
    for (let c = start; c < Math.min(COLUMNS, end); c++) {
      for (let b = 0; b < BANDS; b++) {
        const slot = block * size + Math.floor((b * FEATURE_BANDS) / BANDS);
        (features[slot] as number) +=
          ((spectrum[c * BANDS + b] as number) * FEATURE_BANDS) / BANDS / (end - start);
      }
      let loudest = 1e-6;
      for (let p = 0; p < 12; p++) loudest = Math.max(loudest, chroma[c * 12 + p] as number);
      const audible = Math.min(1, loudest * 40);
      for (let p = 0; p < 12; p++) {
        (features[block * size + FEATURE_BANDS + p] as number) +=
          (((chroma[c * 12 + p] as number) / loudest) * audible * 0.5) / (end - start);
      }
    }
  }
  const similar = new Float32Array(blocks * blocks);
  for (let i = 0; i < blocks; i++) {
    for (let j = i; j < blocks; j++) {
      let distance = 0;
      for (let k = 0; k < size; k++) {
        distance += ((features[i * size + k] as number) - (features[j * size + k] as number)) ** 2;
      }
      const alike = Math.exp(-distance * 1.6);
      similar[i * blocks + j] = alike;
      similar[j * blocks + i] = alike;
    }
  }
  return similar;
}
