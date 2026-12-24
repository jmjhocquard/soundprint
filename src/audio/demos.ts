import { createRandom } from './random.ts';

/**
 * Three original pieces, computed from oscillators, plucked-string delays and
 * seeded noise. No recording or sample is involved. They are chosen to differ:
 * one is built on rhythm, one on slow change, one on harmony.
 */
export const DEMO_RATE = 32_000;

export type DemoId = 'ballast' | 'tidewater' | 'glasswork';

export interface Demo {
  id: DemoId;
  title: string;
  note: string;
  seconds: number;
}

export const DEMOS: readonly Demo[] = [
  { id: 'ballast', title: 'Ballast', note: 'Drum machine, 124 BPM', seconds: 46.45 },
  { id: 'tidewater', title: 'Tidewater', note: 'Slow drones and noise', seconds: 58 },
  { id: 'glasswork', title: 'Glasswork', note: 'Plucked strings', seconds: 48 },
];

type Stereo = [Float32Array, Float32Array];

export function renderDemo(id: DemoId): Stereo {
  const demo = DEMOS.find((item) => item.id === id);
  if (!demo) throw new RangeError(`Unknown demo: ${id}`);
  const frames = Math.round(demo.seconds * DEMO_RATE);
  const mix: Stereo = [new Float32Array(frames), new Float32Array(frames)];
  if (id === 'ballast') ballast(mix);
  else if (id === 'tidewater') tidewater(mix);
  else glasswork(mix);
  return master(mix);
}

const TAU = Math.PI * 2;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Adds one voice. `voice` returns a sample for its own time in seconds. */
function play(
  [left, right]: Stereo,
  at: number,
  length: number,
  level: number,
  pan: number,
  voice: (t: number, i: number) => number,
): void {
  const start = Math.round(at * DEMO_RATE);
  const count = Math.min(left.length - start, Math.round(length * DEMO_RATE));
  const l = level * Math.cos(((pan + 1) * Math.PI) / 4);
  const r = level * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < count; i++) {
    const sample = voice(i / DEMO_RATE, i);
    (left[start + i] as number) += sample * l;
    (right[start + i] as number) += sample * r;
  }
}

/** One-pole low-pass. Each call keeps its own state. */
function lowPass(cutoff: number) {
  let held = 0;
  const share = 1 - Math.exp((-TAU * cutoff) / DEMO_RATE);
  return (value: number) => {
    held += (value - held) * share;
    return held;
  };
}

function ballast(mix: Stereo): void {
  const random = createRandom(0x5eed);
  const step = 60 / 124 / 4;
  const kick = (at: number, level: number) => {
    let phase = 0;
    play(mix, at, 0.5, level, 0, (t) => {
      phase += (TAU * (46 + 170 * Math.exp(-t * 34))) / DEMO_RATE;
      return Math.sin(phase) * Math.exp(-t * 7) + (random() - 0.5) * Math.exp(-t * 260);
    });
  };
  const hat = (at: number, level: number, length: number, pan: number) => {
    const low = lowPass(6500);
    play(mix, at, length * 6, level, pan, (t) => {
      const noise = random() * 2 - 1;
      return (noise - low(noise)) * Math.exp(-t / length);
    });
  };
  const clap = (at: number, level: number) => {
    for (const [i, pan] of [-0.5, 0.4, 0].entries()) {
      const low = lowPass(2600);
      const body = lowPass(700);
      play(mix, at + i * 0.011, 0.3, level, pan, (t) => {
        const noise = low(random() * 2 - 1);
        return (noise - body(noise)) * Math.exp(-t * (i === 2 ? 16 : 90)) * 2.4;
      });
    }
  };
  const bass = (at: number, note: number, length: number, level: number) => {
    const tone = lowPass(480);
    play(mix, at, length, level, 0, (t) => {
      const saw = ((t * hz(note)) % 1) * 2 - 1;
      const gate = Math.min(1, t * 200) * Math.min(1, (length - t) * 90);
      return tone(saw) * gate;
    });
  };
  const stab = (at: number, notes: readonly number[], pan: number, level: number) => {
    for (const note of notes) {
      const tone = lowPass(2400);
      play(mix, at, 0.55, level, pan, (t) => {
        const wave = Math.sign(Math.sin(TAU * hz(note) * t + 2.2 * Math.sin(TAU * hz(note) * t)));
        return tone(wave) * Math.exp(-t * 9) * 0.4;
      });
    }
  };

  const line = [33, 33, 45, 33, 36, 33, 43, 40];
  for (let bar = 0; bar < 24; bar++) {
    const top = bar * 16 * step;
    const breakdown = bar >= 12 && bar < 16;
    const full = bar >= 4 && !breakdown && bar < 23;
    for (let s = 0; s < 16; s++) {
      const at = top + s * step;
      if (!breakdown && bar < 23 && s % 4 === 0) kick(at, 0.95);
      if (bar % 4 === 3 && s === 14 && full) kick(at, 0.7);
      if (bar >= 2 && !breakdown && bar < 23 && s % 4 === 2) hat(at, 0.3, 0.05, 0.25);
      if (full && s % 2 === 1) hat(at, 0.1 + 0.06 * random(), 0.018, s % 4 === 1 ? -0.7 : 0.7);
      if (full && (s === 4 || s === 12)) clap(at, 0.42);
      if (full && [0, 3, 6, 8, 11, 14].includes(s)) {
        bass(at, line[(s + bar) % 8] as number, step * 1.6, 0.55);
      }
      if (bar >= 8 && bar < 23 && [3, 9, 14].includes(s)) {
        const chord = bar % 4 < 2 ? [57, 60, 64, 67] : [53, 57, 60, 64];
        stab(at, chord, s === 9 ? 0.65 : -0.65, breakdown ? 0.16 : 0.22);
      }
    }
    if (breakdown && bar === 15) {
      const low = lowPass(3000);
      play(mix, top, 16 * step, 0.35, 0, (t) => {
        const noise = random() * 2 - 1;
        return (noise - low(noise)) * (t / (16 * step)) ** 2;
      });
    }
  }
}

function tidewater(mix: Stereo): void {
  const random = createRandom(0x71de);
  const drone = (note: number, from: number, to: number, level: number, drift: number) => {
    for (const side of [-1, 1]) {
      const tune = hz(note) * (1 + side * drift);
      const phase = random() * TAU;
      play(mix, from, to - from, level, side * 0.75, (t) => {
        const share = t / (to - from);
        const swell = Math.sin(Math.PI * share) ** 1.6;
        const slow = 0.7 + 0.3 * Math.sin(TAU * 0.07 * t + phase);
        const bright = swell * slow;
        return (
          swell *
          (Math.sin(TAU * tune * t + phase) +
            0.5 * bright * Math.sin(TAU * tune * 2.003 * t) +
            0.3 * bright ** 2 * Math.sin(TAU * tune * 3.01 * t + phase) +
            0.16 * bright ** 3 * Math.sin(TAU * tune * 5.02 * t))
        );
      });
    }
  };
  drone(33, 0, 34, 0.42, 0.0009);
  drone(40, 6, 30, 0.26, 0.0016);
  drone(52, 12, 38, 0.17, 0.0021);
  drone(59, 17, 36, 0.1, 0.0026);
  drone(29, 28, 58, 0.45, 0.0008);
  drone(41, 31, 56, 0.24, 0.0014);
  drone(56, 34, 55, 0.14, 0.0024);
  drone(63, 38, 52, 0.09, 0.0031);

  // Surf: noise that opens and closes, moving across the image.
  for (const [at, length, level, from, to] of [
    [3, 11, 0.5, -0.9, 0.4],
    [15, 13, 0.85, 0.8, -0.6],
    [29, 9, 0.4, -0.3, 0.9],
    [39, 14, 1, 0.9, -0.9],
  ] as const) {
    const filters = [lowPass(900), lowPass(900)];
    const edges = [lowPass(120), lowPass(120)];
    for (const side of [0, 1]) {
      play(mix, at, length, level, side ? 1 : -1, (t) => {
        const share = t / length;
        const pan = from + (to - from) * share;
        const near = side ? (1 + pan) / 2 : (1 - pan) / 2;
        const noise = (filters[side] as (v: number) => number)(random() * 2 - 1);
        const body = noise - (edges[side] as (v: number) => number)(noise);
        return body * Math.sin(Math.PI * share) ** 3 * (0.15 + 0.85 * near) * 0.9;
      });
    }
  }
  // Three bells, far apart.
  for (const [at, note, pan] of [
    [9.5, 76, 0.5],
    [24.2, 83, -0.6],
    [44.8, 80, 0.2],
  ] as const) {
    play(mix, at, 9, 0.12, pan, (t) => {
      const f = hz(note);
      return (
        Math.sin(TAU * f * t) * Math.exp(-t * 0.7) +
        0.5 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-t * 1.5) +
        0.25 * Math.sin(TAU * f * 5.4 * t) * Math.exp(-t * 3.2)
      );
    });
  }
}

function glasswork(mix: Stereo): void {
  const random = createRandom(0x91a5);
  // Karplus-Strong: a burst of noise circling a short delay becomes a string.
  const pluck = (at: number, note: number, level: number, pan: number, ring: number) => {
    const size = DEMO_RATE / hz(note);
    const line = new Float64Array(Math.ceil(size) + 1);
    const soften = lowPass(3800 + level * 4200);
    for (let i = 0; i < line.length; i++) line[i] = soften(random() * 2 - 1);
    let head = 0;
    let last = 0;
    play(mix, at, ring, level, pan, (t) => {
      const whole = Math.floor(size);
      const next = (head + 1) % whole;
      const value = line[head] as number;
      last = 0.5 * (value + (line[next] as number));
      line[head] = last * 0.9962;
      head = next;
      return value * Math.min(1, (ring - t) * 8);
    });
  };
  const chords = [
    [45, 57, 60, 64, 67, 71],
    [41, 53, 60, 64, 69, 72],
    [48, 55, 60, 64, 67, 74],
    [43, 55, 59, 62, 69, 74],
  ];
  const pattern = [0, 2, 4, 3, 5, 1, 4, 2, 5, 3, 4, 1];
  let at = 0.2;
  for (let bar = 0; bar < 16; bar++) {
    const chord = chords[bar % 4] as number[];
    const calm = bar < 2 || bar === 8 || bar === 9;
    const high = bar >= 10 && bar < 14;
    pluck(at, chord[0] as number, 0.5, 0, 5);
    for (let s = 0; s < 12; s++) {
      if (calm && s % 3 !== 0) continue;
      const note =
        (chord[pattern[(s + bar) % 12] as number] as number) + (high && s % 3 === 1 ? 12 : 0);
      const swing = (random() - 0.5) * 0.012;
      pluck(
        Math.max(0, at + s * 0.225 + swing),
        note,
        0.2 + 0.2 * random() + (s % 6 === 0 ? 0.12 : 0),
        Math.sin(s * 1.7 + bar) * 0.8,
        3,
      );
    }
    at += 2.7 + (bar === 7 || bar === 15 ? 0.7 : 0);
  }
}

/** Fades the last second to true zero and sets the peak to -1 dBFS. */
function master(mix: Stereo): Stereo {
  const frames = mix[0].length;
  let peak = 0;
  for (const channel of mix) {
    for (let i = 0; i < frames; i++) {
      const out = Math.min(1, (frames - 1 - i) / DEMO_RATE);
      const value = Math.tanh((channel[i] as number) * 0.9) * out;
      channel[i] = value;
      peak = Math.max(peak, Math.abs(value));
    }
  }
  const gain = 10 ** (-1 / 20) / peak;
  for (const channel of mix) {
    for (let i = 0; i < frames; i++) (channel[i] as number) *= gain;
  }
  return mix;
}
