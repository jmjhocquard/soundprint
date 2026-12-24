import { createRandom } from '../../src/audio/random.ts';

/**
 * Test signals whose loudness, pitch, rhythm or place is known in advance.
 * All are computed, and the same call always gives the same samples.
 */
export const RATE = 44_100;
const TAU = Math.PI * 2;

type Shape = (time: number) => number;

export const tone = (seconds: number, wave: Shape, rate = RATE): Float32Array =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => wave(i / rate));

export const silence = (seconds: number, rate = RATE) =>
  new Float32Array(Math.round(seconds * rate));

export const pure = (seconds: number, hertz: number, level = 0.5, rate = RATE) =>
  tone(seconds, (t) => level * Math.sin(TAU * hertz * t), rate);

/** Glides evenly on the pitch scale, so it is at `from * (to / from) ** share` after a share of it. */
export function sweep(seconds: number, from: number, to: number, level = 0.5, rate = RATE) {
  const pace = Math.log(to / from) / seconds;
  return tone(
    seconds,
    (t) => level * Math.sin((TAU * from * (Math.exp(pace * t) - 1)) / pace),
    rate,
  );
}

export const impulse = (seconds: number, at: number, level = 1, rate = RATE) => {
  const data = silence(seconds, rate);
  data[Math.round(at * rate)] = level;
  return data;
};

/** Evenly spread between -level and level, so its RMS is level over root three. */
export function white(seconds: number, level = 0.5, seed = 1, rate = RATE): Float32Array {
  const random = createRandom(seed);
  return tone(seconds, () => (random() * 2 - 1) * level, rate);
}

/** Equal energy per octave, by Paul Kellet's sum of one-pole filters. */
export function pink(seconds: number, level = 0.5, seed = 1, rate = RATE): Float32Array {
  const random = createRandom(seed);
  const poles = [0.99886, 0.99332, 0.969, 0.8665, 0.55, -0.7616];
  const gains = [0.0555179, 0.0750759, 0.153852, 0.3104856, 0.5329522, -0.016898];
  const held = poles.map(() => 0);
  let late = 0;
  return tone(
    seconds,
    () => {
      const next = random() * 2 - 1;
      let sum = late + next * 0.5362;
      for (let k = 0; k < poles.length; k++) {
        held[k] = (poles[k] as number) * (held[k] as number) + next * (gains[k] as number);
        sum += held[k] as number;
      }
      late = next * 0.115926;
      return (sum / 9) * level;
    },
    rate,
  );
}

/** A tone with `count` overtones that fall off as one over their number. */
export const harmonic = (seconds: number, hertz: number, count: number, level = 0.3, rate = RATE) =>
  tone(
    seconds,
    (t) => {
      let sum = 0;
      for (let n = 1; n <= count; n++) sum += Math.sin(TAU * hertz * n * t) / n;
      return sum * level;
    },
    rate,
  );

export const noteHz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** MIDI notes held together. */
export const chord = (seconds: number, notes: readonly number[], level = 0.6, rate = RATE) =>
  mix(...notes.map((note) => harmonic(seconds, noteHz(note), 4, level / notes.length / 2, rate)));

export function mix(...parts: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(Math.max(...parts.map(({ length }) => length)));
  for (const part of parts)
    for (let i = 0; i < part.length; i++) (out[i] as number) += part[i] as number;
  return out;
}

export function join(...parts: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export const scale = (data: Float32Array, gain: number) => data.map((value) => value * gain);

/** What a recording that is too hot looks like. */
export const clipped = (data: Float32Array, limit = 1) =>
  data.map((value) => Math.max(-limit, Math.min(limit, value)));

export type Hit = 'click' | 'drum' | 'note';

/** One struck sound at each of the given times in seconds. */
export function hits(
  seconds: number,
  times: readonly number[],
  kind: Hit = 'drum',
  level = 0.7,
  rate = RATE,
): Float32Array {
  const data = silence(seconds, rate);
  const random = createRandom(77);
  const [length, decay] = { click: [0.02, 200], drum: [0.2, 14], note: [0.45, 5] }[kind] as [
    number,
    number,
  ];
  times.forEach((time, index) => {
    const start = Math.round(time * rate);
    const hertz = kind === 'note' ? noteHz(57 + ((index * 5) % 12)) : 180;
    for (let i = 0; i < length * rate && start + i < data.length; i++) {
      const t = i / rate;
      const hiss = random() * 2 - 1;
      const ring = Math.sin(TAU * hertz * t);
      const body =
        kind === 'click' ? hiss : kind === 'drum' ? ring + 0.4 * hiss * Math.exp(-120 * t) : ring;
      // A quarter of a millisecond of rise and a fade to nothing, so neither end is a jump.
      const ends = Math.min(1, t * 4000) * (1 - t / length) ** 2;
      (data[start + i] as number) += level * body * Math.exp(-decay * t) * ends;
    }
  });
  return data;
}

export function beats(seconds: number, bpm: number, from = 0.1): number[] {
  const step = 60 / bpm;
  return Array.from(
    { length: Math.ceil((seconds - from - 0.05) / step) },
    (_, i) => from + i * step,
  );
}

/** Pairs of eighths, long then short, as in jazz: two thirds and one third of a beat. */
export const swung = (seconds: number, bpm: number, from = 0.1): number[] =>
  beats(seconds, bpm, from).flatMap((time) => [time, time + (60 / bpm) * (2 / 3)]);

/** Moments with no pulse behind them, about `perSecond` of them a second. */
export function scattered(seconds: number, perSecond: number, seed = 1): number[] {
  const random = createRandom(seed);
  const times: number[] = [];
  for (let t = 0.1; t < seconds - 0.1; t += 0.06 - Math.log(1 - random()) / perSecond)
    times.push(t);
  return times;
}
