/**
 * "Ballast", the built-in demo: 24 seconds of original audio computed from
 * oscillators and seeded noise. No recording or sample is involved.
 */

export const DEMO_RATE = 22_050;
export const DEMO_SECONDS = 24;

interface Hit {
  at: number;
  level: number;
  decay: number;
  pitch: number;
  /** -1 is left, 1 is right. */
  pan: number;
  noise: number;
}

const HITS: readonly Hit[] = [
  // Sparse low hits with long tails.
  hit(0.15, 0.8, 0.55, 46),
  hit(1.7, 0.55, 0.4, 58, -0.4),
  hit(2.9, 0.68, 0.5, 46, 0.3),
  // A steady pulse under the rising drone.
  ...pulse(4, 10, 0.75, (i) => hit(0, 0.5 + 0.03 * i, 0.16, 52, i % 2 ? 0.35 : -0.35, 0.3)),
  // One strike alone in the breakdown.
  hit(11.5, 0.62, 0.22, 70, 0, 0.5),
  // The dense section, with an accent every fourth hit.
  ...pulse(13, 20, 0.5, (i) =>
    i % 4 === 0 ? hit(0, 0.95, 0.3, 44, 0, 0.5) : hit(0, 0.55, 0.12, 62, i % 2 ? 0.6 : -0.6, 0.8),
  ),
  // The last strike rings out.
  hit(20.25, 1, 0.85, 41, 0, 0.35),
];

export function renderDemo(): [Float32Array, Float32Array] {
  const frames = DEMO_RATE * DEMO_SECONDS;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const random = createRandom(0x5eed);

  for (const { at, level, decay, pitch, pan, noise } of HITS) {
    const start = Math.round(at * DEMO_RATE);
    const length = Math.min(frames - start, Math.round(decay * 7 * DEMO_RATE));
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / DEMO_RATE;
      phase += (2 * Math.PI * pitch * (1 + 2.2 * Math.exp(-t * 38))) / DEMO_RATE;
      const body = Math.sin(phase) * Math.exp(-t / decay);
      const click = (random() * 2 - 1) * noise * Math.exp(-t / 0.035);
      const sample = level * (0.8 * body + 0.3 * click);
      add(left, start + i, sample * (1 - Math.max(0, pan) * 0.6));
      add(right, start + i, sample * (1 + Math.min(0, pan) * 0.6));
    }
  }

  for (let i = 0; i < frames; i++) {
    const t = i / DEMO_RATE;
    const level = droneLevel(t);
    if (level === 0) continue;
    const beat = 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.37 * t);
    const low = Math.sin(2 * Math.PI * 82.4 * t) + 0.5 * Math.sin(2 * Math.PI * 123.5 * t);
    add(left, i, level * beat * (low + 0.35 * Math.sin(2 * Math.PI * 247.6 * t)));
    add(right, i, level * beat * (low + 0.35 * Math.sin(2 * Math.PI * 246.1 * t)));
  }

  // Fade the final half second to true zero, then set the peak to -1 dBFS.
  const fade = DEMO_RATE / 2;
  let peak = 0;
  for (let i = 0; i < frames; i++) {
    const gain = Math.min(1, (frames - 1 - i) / fade);
    left[i] = (left[i] ?? 0) * gain;
    right[i] = (right[i] ?? 0) * gain;
    peak = Math.max(peak, Math.abs(left[i] ?? 0), Math.abs(right[i] ?? 0));
  }
  const gain = 10 ** (-1 / 20) / peak;
  for (const channel of [left, right]) {
    for (let i = 0; i < frames; i++) channel[i] = (channel[i] ?? 0) * gain;
  }
  return [left, right];
}

function droneLevel(t: number): number {
  if (t < 4) return 0;
  if (t < 10) return 0.02 + 0.2 * ((t - 4) / 6) ** 2;
  if (t < 10.4) return 0.22 * (1 - (t - 10) / 0.4) ** 2;
  if (t < 13) return 0;
  if (t < 20) return 0.16 + 0.1 * ((t - 13) / 7);
  if (t < 20.25) return 0.26 * (1 - (t - 20) / 0.25);
  return 0;
}

function hit(at: number, level: number, decay: number, pitch: number, pan = 0, noise = 0.15): Hit {
  return { at, level, decay, pitch, pan, noise };
}

function pulse(from: number, to: number, every: number, make: (index: number) => Hit): Hit[] {
  const count = Math.floor((to - from) / every);
  return Array.from({ length: count }, (_, i) => ({ ...make(i), at: from + i * every }));
}

function add(channel: Float32Array, index: number, value: number): void {
  channel[index] = (channel[index] ?? 0) + value;
}

/** mulberry32. Seeded so the demo is the same on every load. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}
