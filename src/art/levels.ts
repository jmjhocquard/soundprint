import { FEATURES, STEPS } from './features.ts';
import { evenOut, type Passage, type Reading } from './passage.ts';

/** The floor and contrast of the reading, for a value from 0 to 1. */
export const shaped = (value: number, { floor, contrast }: Reading): number =>
  floor >= 1 ? 0 : Math.max(0, (value - floor) / (1 - floor)) ** contrast;

/**
 * Loudness of `count` equal parts, from the quiet end of the passage to its
 * loud end, so that a heavily compressed mix still shows its rhythm.
 */
export function loudParts(passage: Passage, count: number, reading: Reading): Float32Array {
  const loud = passage.whole.loudness(count);
  if (reading.even) evenOut(loud, count, reading.even);
  const sorted = Float32Array.from(loud).sort();
  const low = sorted[Math.floor(sorted.length * 0.08)] as number;
  const high = sorted[Math.floor(sorted.length * 0.98)] as number;
  // Steady music is not blown up into something restless.
  const span = Math.max(high - low, 0.12);
  const base = high - span;
  const parts = loud.map((value) =>
    shaped(Math.max(0, Math.min(1, (value - base) / span)), reading),
  );
  return passage.hush(parts, count);
}

/** Lows, middles and highs of `count` equal parts, each against its own loudest moment. */
export function threeRegisters(
  passage: Passage,
  count: number,
  reading: Reading,
): [Float32Array, Float32Array, Float32Array] {
  const parts = (id: 'low' | 'middle' | 'high') => {
    const read = FEATURES[id].read(passage);
    const reads = Math.max(1, Math.round(STEPS / count));
    // In full, for a rounded one would move marks of older sheets by a hair.
    const levels = Float64Array.from({ length: count }, (_, i) => {
      let sum = 0;
      for (let r = 0; r < reads; r++) sum += read((i + (r + 0.5) / reads) / count);
      return sum / reads;
    });
    if (reading.even) evenOut(levels, count, reading.even);
    return Float32Array.from(levels, (level) => shaped(Math.min(1, level), reading));
  };
  return [parts('low'), parts('middle'), parts('high')];
}
