import { createRandom } from '../../src/audio/random.ts';

/**
 * Short original pieces for judging artwork, computed from oscillators and
 * seeded noise like the demos of the studio. No recording, sample or existing
 * melody is involved. Each stands for a kind of music, and they are chosen to
 * differ in what the analysis measures.
 */
const RATE = 32_000;

export const STUDIES = [
  { id: 'ambient', note: 'Airy pads, one long arch, no pulse', seconds: 48 },
  { id: 'techno', note: 'Machine beat at 134 BPM, nearly mono', seconds: 43 },
  { id: 'house', note: 'Shuffled beat at 120 BPM, wide organ chords', seconds: 48 },
  { id: 'jazz', note: 'Swung ride, walking bass, sparse piano', seconds: 46 },
  {
    id: 'chamber',
    note: 'Four bowed voices that enter one by one, then a plucked bass',
    seconds: 54,
  },
  { id: 'rock', note: 'Verse and chorus, two hard-panned guitars', seconds: 45 },
  { id: 'shoegaze', note: 'A wall of guitars at one level', seconds: 40 },
  { id: 'noise', note: 'Bursts, tones and long silences', seconds: 36 },
  { id: 'percussion', note: 'Hand drums in three against four', seconds: 30 },
  { id: 'phasing', note: 'One mallet pattern, left and right drifting apart', seconds: 50 },
  { id: 'orchestra', note: 'From a murmur to full brass and back', seconds: 60 },
  { id: 'voice', note: 'A single sung line with breaths', seconds: 34 },
  { id: 'blip', note: 'Two seconds, three notes', seconds: 2 },
  { id: 'faint', note: 'A few soft notes at -52 dBFS', seconds: 24 },
] as const;

export type StudyId = (typeof STUDIES)[number]['id'];

type Stereo = [Float32Array, Float32Array];

export function renderStudy(id: StudyId): Stereo {
  const study = STUDIES.find((item) => item.id === id);
  if (!study) throw new RangeError(`Unknown study: ${id}`);
  const mix = bus(study.seconds);
  PIECES[id](mix);
  return master(mix, id === 'faint' ? -52 : id === 'shoegaze' ? -0.3 : -1);
}

const TAU = Math.PI * 2;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

function bus(seconds: number): Stereo {
  const frames = Math.round(seconds * RATE);
  return [new Float32Array(frames), new Float32Array(frames)];
}

/** Adds one voice. `voice` returns a sample for its own time in seconds. */
function play(
  [left, right]: Stereo,
  at: number,
  length: number,
  level: number,
  pan: number,
  voice: (t: number) => number,
): void {
  const start = Math.max(0, Math.round(at * RATE));
  const count = Math.min(left.length - start, Math.round(length * RATE));
  const l = level * Math.cos(((pan + 1) * Math.PI) / 4);
  const r = level * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < count; i++) {
    const sample = voice(i / RATE);
    (left[start + i] as number) += sample * l;
    (right[start + i] as number) += sample * r;
  }
}

/** One-pole low-pass. Each call keeps its own state. */
function lowPass(cutoff: number) {
  let held = 0;
  const share = 1 - Math.exp((-TAU * cutoff) / RATE);
  return (value: number) => {
    held += (value - held) * share;
    return held;
  };
}

/** Two-pole band-pass whose centre may move from sample to sample. */
function bandPass(q: number) {
  let low = 0;
  let band = 0;
  return (value: number, centre: number) => {
    const f = 2 * Math.sin((Math.PI * Math.min(centre, RATE / 7)) / RATE);
    low += f * band;
    band += f * (value - low - band / q);
    return band / q;
  };
}

/** Rises over `attack` seconds, falls over the last `release` seconds. */
const swell = (t: number, length: number, attack: number, release: number) =>
  Math.min(1, t / attack) * Math.min(1, Math.max(0, (length - t) / release));

/** Schroeder's room: four combs into two all-passes, tuned apart left and right. */
function room(mix: Stereo, decay: number, wet: number): void {
  for (const [side, channel] of mix.entries()) {
    const combs = [1187, 1361, 1523, 1699].map((n) => new Float32Array(n + side * 37));
    const gains = combs.map((comb) => 10 ** ((-3 * comb.length) / RATE / decay));
    const passes = [241, 83].map((n) => new Float32Array(n + side * 11));
    const damp = combs.map(() => lowPass(4200));
    for (let i = 0; i < channel.length; i++) {
      const dry = channel[i] as number;
      let sum = 0;
      for (const [k, comb] of combs.entries()) {
        const at = i % comb.length;
        const out = comb[at] as number;
        comb[at] = dry + (damp[k] as (v: number) => number)(out) * (gains[k] as number);
        sum += out / 4;
      }
      for (const pass of passes) {
        const at = i % pass.length;
        const out = (pass[at] as number) - 0.6 * sum;
        pass[at] = sum + 0.6 * out;
        sum = out;
      }
      channel[i] = dry * (1 - wet) + sum * wet;
    }
  }
}

function add(mix: Stereo, other: Stereo, gain: number): void {
  for (const side of [0, 1] as const) {
    for (let i = 0; i < mix[side].length; i++) {
      (mix[side][i] as number) += (other[side][i] as number) * gain;
    }
  }
}

function kick(mix: Stereo, at: number, level: number, deep = 46, length = 0.4): void {
  let phase = 0;
  play(mix, at, length, level, 0, (t) => {
    phase += (TAU * (deep + 180 * Math.exp(-t * 38))) / RATE;
    return Math.sin(phase) * Math.exp((-t * 3.2) / length);
  });
}

/** Filtered noise that dies away: hats, cymbals, brushes, snares. */
function hiss(
  mix: Stereo,
  random: () => number,
  at: number,
  level: number,
  length: number,
  pan: number,
  above: number,
  below = 15_000,
): void {
  const floor = lowPass(above);
  const roof = lowPass(below);
  play(mix, at, length * 5, level, pan, (t) => {
    const noise = roof(random() * 2 - 1);
    return (noise - floor(noise)) * Math.exp(-t / length);
  });
}

/** Struck string or bar: partials that die away faster the higher they are. */
function struck(
  mix: Stereo,
  at: number,
  note: number,
  level: number,
  pan: number,
  ring: number,
  partials: readonly (readonly [number, number])[],
): void {
  for (const [ratio, share] of partials) {
    const turn = TAU * hz(note) * ratio;
    const fade = Math.exp(-(ratio ** 0.7) / ring / RATE);
    let held = share;
    play(mix, at, (ring * 4) / ratio ** 0.7, level, pan, (t) => {
      held *= fade;
      return held * Math.sin(turn * t) * Math.min(1, t * 600);
    });
  }
}
const PIANO = [
  [1, 1],
  [2.001, 0.5],
  [3.004, 0.28],
  [4.01, 0.14],
  [6.03, 0.06],
] as const;
const MALLET = [
  [1, 1],
  [3.93, 0.35],
  [9.2, 0.12],
] as const;

/** Bowed or blown: a saw behind a filter that opens with the loudness. */
function sustained(
  mix: Stereo,
  at: number,
  length: number,
  note: number,
  level: number,
  pan: number,
  { attack = 0.25, release = 0.35, bright = 1800, vibrato = 0.004, rate = 5.2 } = {},
): void {
  let phase = 0;
  let held = 0;
  let held2 = 0;
  const f = hz(note);
  play(mix, at, length, level, pan, (t) => {
    const loud = swell(t, length, attack, release);
    phase += (f * (1 + vibrato * Math.min(1, t) * Math.sin(TAU * rate * t))) / RATE;
    const saw = (phase % 1) * 2 - 1;
    const share = Math.min(0.9, (TAU * (200 + bright * loud)) / RATE);
    held += (saw - held) * share;
    held2 += (held - held2) * share;
    return held2 * loud;
  });
}

function ambient(mix: Stereo): void {
  const random = createRandom(0xa1b);
  const notes = [62, 69, 73, 76, 80, 66, 71, 78, 83, 85, 74, 81];
  for (const [i, note] of notes.entries()) {
    const at = i * 2.6;
    const length = 15 + 4 * random();
    for (const side of [-1, 1]) {
      const f = hz(note) * (1 + side * 0.0015 * (1 + random()));
      const phase = random() * TAU;
      const slow = 0.05 + 0.08 * random();
      play(mix, at + (side > 0 ? 1.4 : 0), length, 0.2, side * 0.95, (t) => {
        const loud = Math.sin((Math.PI * t) / length) ** 2;
        const beat = 0.6 + 0.4 * Math.sin(TAU * slow * t + phase);
        return (
          loud *
          (Math.sin(TAU * f * t + phase) * beat + 0.25 * loud * Math.sin(TAU * f * 2 * t) * beat)
        );
      });
    }
  }
  for (const side of [-1, 1]) {
    const air = bandPass(1.2);
    play(mix, 0, 48, 0.5, side, (t) => {
      const arch = Math.sin((Math.PI * t) / 48) ** 2;
      return air(random() * 2 - 1, 1500 + 3500 * arch + 600 * Math.sin(t * 0.7 + side)) * arch;
    });
  }
  room(mix, 4, 0.5);
}

function techno(mix: Stereo): void {
  const random = createRandom(0x7ec);
  const step = 60 / 134 / 4;
  const acid = [38, 38, 50, 38, 41, 38, 38, 53, 38, 48, 38, 38, 45, 38, 41, 50];
  for (let bar = 0; bar < 23; bar++) {
    const top = bar * 16 * step;
    const pause = bar === 11 || bar === 12;
    for (let s = 0; s < 16; s++) {
      const at = top + s * step;
      if (!pause && s % 4 === 0) kick(mix, at, 1, 48, 0.32);
      if (!pause) kick(mix, at, s % 4 === 0 ? 0 : 0.3, 44, 0.12);
      if (bar >= 4 && !pause && s % 4 === 2) hiss(mix, random, at, 0.45, 0.04, 0.1, 6000);
      if (bar >= 6 && !pause && s % 8 === 4) hiss(mix, random, at, 0.5, 0.05, 0, 900, 4000);
      if (bar >= 2 && bar < 21) {
        const open = 300 + 3600 * Math.max(0, Math.sin((Math.PI * (bar - 2 + s / 16)) / 9.5)) ** 2;
        const filter = bandPass(7);
        const f = hz(acid[(s + (bar % 2) * 3) % 16] as number);
        play(mix, at, step * 0.95, 0.9, 0.05, (t) => {
          const saw = ((t * f) % 1) * 2 - 1;
          return filter(saw, 150 + open * Math.exp(-t * 16)) * swell(t, step * 0.95, 0.002, 0.01);
        });
      }
    }
  }
}

function house(mix: Stereo): void {
  const random = createRandom(0x405e);
  const step = 60 / 120 / 4;
  const chords = [
    [50, 65, 69, 72, 76],
    [43, 62, 65, 71, 76],
    [48, 64, 67, 71, 74],
    [45, 61, 67, 70, 76],
  ];
  for (let bar = 0; bar < 24; bar++) {
    const top = bar * 16 * step;
    const chord = chords[bar % 4] as number[];
    const drums = bar < 14 || bar >= 17;
    for (let s = 0; s < 16; s++) {
      const at = top + (s + (s % 2) * 0.24) * step;
      if (drums && s % 4 === 0) kick(mix, at, 0.8, 52, 0.3);
      if (drums && bar >= 2 && s % 4 === 2) hiss(mix, random, at, 0.3, 0.07, 0.5, 5500);
      if (drums && bar >= 2 && s % 2 === 1) hiss(mix, random, at, 0.13, 0.02, -0.6, 7000);
      if (drums && bar >= 4 && s % 8 === 4) hiss(mix, random, at, 0.4, 0.07, -0.1, 1100, 6000);
      if (bar >= 4 && [0, 3, 7, 10].includes(s)) {
        const f = hz((chord[0] as number) - (s === 7 ? 0 : 12) + 12);
        play(mix, at, step * 2, 0.5, 0, (t) => {
          return (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * f * 2 * t)) * Math.exp(-t * 5);
        });
      }
      if (bar >= 8 && [2, 5, 11, 14].includes(s)) {
        for (const [k, note] of chord.slice(1).entries()) {
          const f = hz(note);
          for (const side of [-1, 1]) {
            play(mix, at + (side > 0 ? 0.012 : 0), 0.34, 0.12, side * 0.9, (t) => {
              const w = TAU * f * (1 + side * 0.002) * t;
              return (
                (Math.sin(w + k) + 0.6 * Math.sin(w * 2) + 0.4 * Math.sin(w * 3 + side)) *
                Math.exp(-t * 7)
              );
            });
          }
        }
      }
    }
  }
}

function jazz(mix: Stereo): void {
  const random = createRandom(0x1a22);
  const beat = 60 / 152;
  const walk = [
    [38, 41, 45, 44, 43, 47, 50, 49],
    [48, 52, 55, 52, 45, 49, 52, 51],
    [50, 48, 45, 41, 43, 41, 38, 37],
    [36, 40, 43, 45, 46, 43, 40, 39],
  ];
  const comps = [
    [65, 69, 72, 76],
    [59, 65, 69, 74],
    [64, 67, 71, 74],
    [61, 67, 70, 76],
  ];
  const run = [77, 74, 72, 69, 71, 74, 76, 79, 78, 74, 70, 67];
  for (let b = 0; b < 112; b++) {
    const late = (random() - 0.5) * 0.02;
    const at = 0.1 + b * beat + late;
    const bar = Math.floor(b / 4);
    const loud = 0.75 + 0.25 * Math.sin((b / 112) * Math.PI);
    hiss(mix, random, at, 0.16 * loud, b % 2 ? 0.2 : 0.12, 0.55, 5200);
    if (b % 2) hiss(mix, random, at + beat * 0.66, 0.09 * loud, 0.09, 0.55, 5600);
    if (b % 4 === 1 || b % 4 === 3) hiss(mix, random, at, 0.13, 0.05, 0.3, 1800, 7000);
    struck(mix, at, (walk[bar % 4] as number[])[b % 8] as number, 0.55, -0.1, 0.28, PIANO);
    if (random() < 0.34) {
      const chord = comps[bar % 4] as number[];
      const push = random() < 0.5 ? beat * 0.66 : 0;
      for (const note of chord) struck(mix, at + push, note, 0.13, -0.55, 0.3, PIANO);
    }
    if (bar >= 8 && bar < 22 && random() < 0.62) {
      const count = random() < 0.4 ? 3 : 1;
      for (let k = 0; k < count; k++) {
        const note = run[Math.floor(random() * run.length)] as number;
        struck(mix, at + (k * beat) / count, note, 0.24, -0.45, 0.35, PIANO);
      }
    }
  }
  room(mix, 0.7, 0.18);
}

function chamber(mix: Stereo): void {
  const random = createRandom(0xc4a);
  // Each voice: pan, first entry, then pairs of note and length in slow beats.
  const voices = [
    [-0.7, 0, [67, 3, 70, 1, 69, 2, 65, 2, 74, 3, 72, 1, 70, 2, 67, 4, 75, 2, 74, 3, 70, 3, 66, 4]],
    [-0.25, 8, [62, 2, 65, 2, 63, 3, 60, 1, 67, 2, 66, 2, 62, 4, 67, 3, 65, 1, 63, 2, 62, 4]],
    [0.3, 14, [55, 4, 58, 2, 57, 2, 60, 3, 58, 1, 55, 3, 57, 3, 58, 2, 54, 4]],
    [0.7, 20, [43, 4, 41, 2, 38, 2, 46, 4, 45, 2, 39, 3, 38, 5]],
  ] as const;
  for (const [pan, entry, line] of voices) {
    let at = 0.3 + entry * 1.05;
    for (let i = 0; i < line.length; i += 2) {
      const length = (line[i + 1] as number) * (1.18 + 0.2 * random());
      const arch = 0.35 + 0.65 * Math.sin((Math.PI * Math.min(1, at / 50)) ** 1.1 / 1.15) ** 2;
      sustained(mix, at, length * 1.06, line[i] as number, 0.42 * arch, pan, {
        attack: 0.12 + 0.2 * random(),
        release: 0.3,
        bright: 900 + 2600 * arch,
        vibrato: 0.005,
      });
      at += length;
    }
  }
  // From the third entry on, the lowest voice also plucks.
  const plucks = [43, 50, 55, 46, 53, 58, 41, 48, 57, 38, 50, 54];
  for (let i = 0; i < 34; i++) {
    struck(mix, 15 + i * 1.05, plucks[i % 12] as number, 0.6, 0.7, 0.3, PIANO);
  }
  room(mix, 1.6, 0.3);
}

function rock(mix: Stereo): void {
  const random = createRandom(0x20c);
  const beat = 60 / 146;
  const riff = [40, 40, 43, 40, 45, 40, 47, 43];
  const roots = [40, 45, 43, 47];
  const guitars = bus(45);
  for (let bar = 0; bar < 27; bar++) {
    const top = bar * 4 * beat;
    const chorus = (bar >= 8 && bar < 14) || bar >= 20;
    const last = bar === 26;
    for (let e = 0; e < 8; e++) {
      const at = top + (e * beat) / 2;
      if (last && e > 0) break;
      if ([0, 3, 4].includes(e) || (chorus && e === 7)) kick(mix, at, 0.85, 55, 0.22);
      if (e === 2 || e === 6) {
        hiss(mix, random, at, 0.75, 0.07, 0, 500, 8000);
        kick(mix, at, 0.3, 170, 0.1);
      }
      hiss(mix, random, at, chorus ? 0.4 : 0.1, chorus ? 0.25 : 0.03, 0.4, 5000);
      if (bar % 8 === 7 && e >= 4) {
        kick(mix, at + beat / 4, 0.5, 150 - e * 12, 0.16);
        kick(mix, at, 0.5, 170 - e * 12, 0.16);
      }
      const root = chorus ? (roots[bar % 4] as number) : (riff[e] as number);
      if (chorus ? e % 4 === 0 : true) {
        const length = last ? 3 : chorus ? beat * 1.95 : beat * 0.36;
        // The verse has one guitar and room around it, the chorus both.
        for (const side of chorus || last ? [-1, 1] : [-1]) {
          const notes = chorus ? [root, root + 7, root + 12, root + 16] : [root, root + 7];
          for (const note of notes) {
            const f = hz(note) * (1 + side * 0.002 * random());
            play(guitars, at + 0.006 * random(), length, chorus ? 0.5 : 0.12, side, (t) => {
              return (((t * f) % 1) * 2 - 1) * swell(t, length, 0.003, 0.02);
            });
          }
        }
        sustained(mix, at, length, root - 12, chorus ? 0.6 : 0.3, 0, {
          attack: 0.01,
          release: 0.03,
          bright: 700,
        });
      }
    }
  }
  for (const channel of guitars) {
    const cabinet = lowPass(3400);
    const thin = lowPass(110);
    for (let i = 0; i < channel.length; i++) {
      const value = cabinet(Math.tanh((channel[i] as number) * 5));
      channel[i] = value - thin(value);
    }
  }
  add(mix, guitars, 0.42);
}

function shoegaze(mix: Stereo): void {
  const random = createRandom(0x5106);
  const wall = bus(40);
  const chords = [
    [40, 47, 52, 59, 64, 66],
    [45, 52, 57, 59, 64, 69],
    [42, 49, 57, 61, 64, 68],
    [38, 45, 54, 57, 64, 66],
  ];
  for (let i = 0; i < 8; i++) {
    for (const note of chords[i % 4] as number[]) {
      for (const side of [-1, 1]) {
        const f = hz(note) * (1 + side * 0.004 * random());
        const wobble = 0.3 + 0.5 * random();
        let phase = random();
        play(wall, i * 5 - 0.4, 6, 0.4, side * 0.9, (t) => {
          // The whole chord bends, as when an arm rests on the tremolo bar.
          phase += (f * (1 + 0.009 * Math.sin(TAU * wobble * t))) / RATE;
          return ((phase % 1) * 2 - 1) * swell(t, 6, 0.6, 0.8);
        });
      }
    }
  }
  for (const [side, channel] of wall.entries()) {
    const roof = lowPass(5200);
    for (let i = 0; i < channel.length; i++) {
      const fuzz = Math.tanh((channel[i] as number) * 7 + 0.35 * (random() * 2 - 1));
      channel[i] = roof(fuzz) + 0.12 * (random() * 2 - 1) * (side ? 1 : 0.9);
    }
  }
  room(wall, 2.4, 0.45);
  add(mix, wall, 1);
  const beat = 60 / 92;
  for (let b = 0; b < 60; b++) {
    if (b % 4 === 0 || b % 8 === 5) kick(mix, b * beat, 0.4, 50, 0.3);
    if (b % 4 === 2) hiss(mix, random, b * beat, 0.3, 0.12, 0, 700, 7000);
  }
}

function noise(mix: Stereo): void {
  const random = createRandom(0x9015e);
  const events = [
    [0.4, 1.3, 'grind', -0.9],
    [2.1, 0.05, 'tick', 0.9],
    [2.4, 0.05, 'tick', -0.9],
    [5.8, 3.2, 'whistle', 0.8],
    [9.2, 0.5, 'grind', 0.2],
    [12.6, 0.05, 'tick', 0],
    [12.72, 0.05, 'tick', 0.6],
    [12.8, 0.05, 'tick', -0.6],
    [12.86, 0.05, 'tick', 0.9],
    [12.9, 2.6, 'grind', 0.7],
    [19.5, 4.6, 'hum', -0.8],
    [22, 0.9, 'whistle', -1],
    [24.1, 0.3, 'grind', 1],
    [27.8, 0.05, 'tick', -1],
    [29.6, 3.9, 'grind', -0.4],
    [30.4, 2.8, 'whistle', 0.9],
  ] as const;
  for (const [at, length, kind, pan] of events) {
    const filter = bandPass(kind === 'whistle' ? 40 : 3);
    const from = 300 + 5200 * random();
    const to = 300 + 5200 * random();
    let held = 0;
    let left = 0;
    play(mix, at, length, kind === 'tick' ? 1 : 0.8, pan, (t) => {
      const share = t / length;
      const edge = Math.min(1, t * 900) * Math.min(1, (length - t) * 900);
      if (kind === 'hum') {
        const w = TAU * 41 * t;
        return Math.tanh(3 * Math.sin(w) + Math.sin(w * 7.03) * share * 2) * edge * share;
      }
      if (kind === 'tick') return (random() * 2 - 1) * Math.exp(-t * 180);
      const centre = from * (to / from) ** share;
      if (kind === 'whistle') return filter(random() * 2 - 1, centre) * 7 * edge * (1 - share);
      // Crushed noise: one random value is held for a while, longer and longer.
      if (left-- <= 0) {
        held = random() * 2 - 1;
        left = Math.floor(2 + 26 * share * random());
      }
      return (0.5 * held + filter(held, centre)) * edge;
    });
  }
}

function percussion(mix: Stereo): void {
  const random = createRandom(0x9e2c);
  const step = 60 / 104 / 4;
  const drum = (at: number, pitch: number, level: number, pan: number, open: boolean) => {
    let phase = 0;
    play(mix, at, open ? 0.5 : 0.12, level, pan, (t) => {
      phase += (TAU * pitch * (1 + 0.35 * Math.exp(-t * 45))) / RATE;
      const slap = (random() * 2 - 1) * Math.exp(-t * (open ? 300 : 130));
      const skin = Math.sin(phase) + 0.35 * Math.sin(phase * 1.59) * Math.exp(-t * 30);
      return skin * Math.exp(-t * (open ? 11 : 42)) + slap * 0.7;
    });
  };
  for (let s = 0; s < 200; s++) {
    const part = Math.floor(s / 48);
    const at = 0.05 + s * step + (random() - 0.5) * 0.012;
    if (s % 16 === 0) drum(at, 82, 0.95, 0, true);
    if (s % 16 === 10) drum(at, 82, 0.7, 0, true);
    if (s % 3 === 0) drum(at, 196, 0.45 + 0.3 * random(), -0.65, s % 6 === 0);
    if (part >= 1 && s % 4 === 2) drum(at, 262, 0.35 + 0.3 * random(), 0.65, random() < 0.4);
    if (part >= 2 && random() < 0.45) drum(at, 330, 0.18 + 0.2 * random(), 0.35, false);
    if (part >= 1 && s % 8 === 4) hiss(mix, random, at, 0.55, 0.02, -0.3, 1500, 6000);
    if (part === 3) hiss(mix, random, at, 0.08 + (s % 4 === 0 ? 0.1 : 0), 0.03, 0.8, 6500);
  }
  drum(29.2, 82, 0.9, 0, false);
}

function phasing(mix: Stereo): void {
  const pattern = [64, 66, 71, 73, 74, 66, 64, 73, 71, 66, 74, 73];
  const patternB = [64, 69, 71, 76, 74, 69, 64, 76, 71, 69, 74, 76];
  for (const [side, step] of [0.14, 0.1382].entries()) {
    for (let i = 0; i * step < 48.6; i++) {
      const at = 0.1 + i * step;
      const note = (at > 26 ? patternB : pattern)[i % 12] as number;
      struck(mix, at, note, 0.34, side ? 1 : -1, 0.09, MALLET);
    }
  }
}

function orchestra(mix: Stereo): void {
  const random = createRandom(0x02c4);
  const arch = (t: number) =>
    t < 41 ? 0.03 + 0.97 * (t / 41) ** 2.4 : 0.9 * ((60 - t) / 19) ** 1.7;
  const chords = [
    [36, 48, 55, 60, 63, 67, 72, 79],
    [32, 44, 51, 60, 63, 68, 75, 80],
    [41, 48, 53, 60, 65, 68, 72, 77],
    [31, 43, 50, 59, 62, 67, 74, 83],
    [36, 48, 55, 63, 67, 72, 75, 84],
  ];
  for (let bar = 0; bar < 15; bar++) {
    const at = bar * 4;
    const chord = chords[bar % 5] as number[];
    const loud = Math.max(0.02, arch(at + 2));
    for (const [k, note] of chord.entries()) {
      // Low voices sit right and high voices left, as the players do.
      const pan = 0.8 - (1.6 * k) / 7;
      for (const twin of [0, 1]) {
        sustained(
          mix,
          at,
          4.3,
          note + 0.06 * (random() - 0.5),
          0.2 * loud,
          pan * (1 - twin * 0.4),
          {
            attack: 0.5,
            release: 0.5,
            bright: 500 + 5000 * loud,
            rate: 5 + random(),
          },
        );
      }
    }
    if (loud > 0.12) {
      for (let s = 0; s < 32; s++) {
        const note = (chord[4 + (s % 4)] as number) + 12;
        sustained(mix, at + s / 8, 0.13, note, 0.16 * arch(at + s / 8), -0.6, {
          attack: 0.01,
          release: 0.05,
          bright: 6000,
          vibrato: 0,
        });
      }
    }
    if (loud > 0.35) {
      for (const [k, note] of chord.slice(1, 5).entries()) {
        sustained(mix, at + (k % 2) * 0.02, 2.6, note, 0.3 * loud, 0.35, {
          attack: 0.06,
          release: 0.5,
          bright: 5200,
        });
      }
      for (let k = 0; k < (loud > 0.7 ? 8 : 2); k++) {
        struck(mix, at + k * 0.5, chord[0] as number, 0.7 * loud, 0.2, 0.35, [
          [1, 1],
          [1.5, 0.5],
          [2.02, 0.3],
        ]);
      }
    }
    if (bar === 10) hiss(mix, random, at, 0.6, 1.3, -0.2, 3000);
  }
  room(mix, 2.2, 0.35);
}

function voice(mix: Stereo): void {
  const random = createRandom(0x601ce);
  // Phrases of note, seconds and vowel (first and second formant).
  const vowels = { a: [760, 1180], o: [430, 800], e: [480, 1900], i: [300, 2300] } as const;
  const phrases = [
    [0.5, [57, 0.7, 'a', 60, 0.5, 'a', 59, 1.6, 'o']],
    [5.2, [57, 0.4, 'e', 62, 1.1, 'a', 60, 0.4, 'e', 64, 2.4, 'i']],
    [12.4, [65, 0.6, 'a', 64, 0.5, 'o', 60, 0.6, 'o', 62, 2.1, 'a']],
    [18.2, [69, 2.3, 'a', 67, 0.4, 'e', 64, 0.5, 'e', 65, 0.6, 'i', 62, 1.9, 'o']],
    [26.6, [60, 0.7, 'o', 59, 0.8, 'a', 57, 4.1, 'o']],
  ] as const;
  for (const [start, notes] of phrases) {
    hiss(mix, random, start - 0.35, 0.05, 0.08, 0, 1500, 6000);
    const total = notes.reduce<number>((s, v, i) => s + (i % 3 === 1 ? (v as number) : 0), 0);
    const first = bandPass(9);
    const second = bandPass(12);
    const third = bandPass(12);
    let phase = 0;
    let f = hz((notes[0] as number) - 1);
    let f1 = 500;
    let f2 = 1200;
    play(mix, start, total, 1.1, 0, (t) => {
      let k = 0;
      let past = 0;
      while (k + 3 < notes.length && t > past + (notes[k + 1] as number)) {
        past += notes[k + 1] as number;
        k += 3;
      }
      const vowel = vowels[notes[k + 2] as keyof typeof vowels];
      f += (hz(notes[k] as number) - f) * 0.0009;
      f1 += (vowel[0] - f1) * 0.0006;
      f2 += (vowel[1] - f2) * 0.0006;
      const held = Math.min(1, Math.max(0, t - past - 0.35));
      phase += (f * (1 + 0.014 * held * Math.sin(TAU * 5.4 * t))) / RATE;
      const pulse = (1 - (phase % 1)) ** 5 * 2 - 0.33 + 0.02 * (random() * 2 - 1);
      const loud = swell(t, total, 0.09, 0.4) * (0.7 + 0.3 * Math.sin((Math.PI * t) / total));
      return (first(pulse, f1) + 0.6 * second(pulse, f2) + 0.2 * third(pulse, 2900)) * loud;
    });
  }
}

function blip(mix: Stereo): void {
  struck(mix, 0.08, 62, 0.8, -0.5, 0.2, PIANO);
  struck(mix, 0.52, 74, 0.6, 0.5, 0.2, MALLET);
  struck(mix, 1.05, 55, 0.9, 0, 0.35, PIANO);
}

function faint(mix: Stereo): void {
  const random = createRandom(0xfa1);
  for (const [at, note, level] of [
    [0.6, 64, 0.5],
    [3.1, 71, 0.3],
    [4.4, 67, 0.4],
    [8.9, 59, 0.6],
    [9.1, 74, 0.25],
    [14.2, 66, 0.35],
    [17.5, 52, 0.5],
    [18.3, 76, 0.2],
  ] as const) {
    struck(mix, at, note, level, note > 65 ? 0.4 : -0.4, 1.1, PIANO);
  }
  // The hiss of the room, about 45 dB below the notes.
  for (const side of [-1, 1]) play(mix, 0, 24, 0.003, side, () => random() * 2 - 1);
}

const PIECES: Record<StudyId, (mix: Stereo) => void> = {
  ambient,
  techno,
  house,
  jazz,
  chamber,
  rock,
  shoegaze,
  noise,
  percussion,
  phasing,
  orchestra,
  voice,
  blip,
  faint,
};

/** Fades the last moment to true zero and sets the peak, in dBFS. */
function master(mix: Stereo, decibels: number): Stereo {
  const frames = mix[0].length;
  const fade = Math.min(0.8, frames / RATE / 8);
  let peak = 0;
  for (const channel of mix) {
    for (let i = 0; i < frames; i++) {
      const out = Math.min(1, (frames - 1 - i) / RATE / fade);
      const value = Math.tanh((channel[i] as number) * 0.9) * out;
      channel[i] = value;
      peak = Math.max(peak, Math.abs(value));
    }
  }
  const gain = 10 ** (decibels / 20) / peak;
  for (const channel of mix) {
    for (let i = 0; i < frames; i++) (channel[i] as number) *= gain;
  }
  return mix;
}
