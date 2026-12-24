import { describe, expect, it } from 'vitest';
import { DEMO_RATE, renderDemo } from '../src/audio/demos.ts';
import { EmptyAudioError, Extractor, extract } from '../src/audio/extract.ts';
import { createRandom } from '../src/audio/random.ts';
import {
  BANDS,
  COLUMNS,
  FIGURE_POINTS,
  FIGURES,
  HIGHEST_HZ,
  LOWEST_HZ,
  type SoundMap,
  toDecibels,
} from '../src/audio/soundmap.ts';
import { DEMO_IDS } from './support/sounds.ts';
import { sine } from './support/wav.ts';

const RATE = 44_100;
const join = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((part) => [...part]));
const noise = (seconds: number, level: number, seed = 1) => {
  const random = createRandom(seed);
  return Float32Array.from({ length: seconds * RATE }, () => (random() * 2 - 1) * level);
};
/** Short decaying bursts at a steady tempo. */
const clicks = (seconds: number, bpm: number) => {
  const data = new Float32Array(seconds * RATE);
  const random = createRandom(9);
  for (let beat = 0; (beat * 60) / bpm < seconds; beat++) {
    const start = Math.round(((beat * 60) / bpm) * RATE);
    for (let i = 0; i < 2000 && start + i < data.length; i++) {
      data[start + i] = (random() * 2 - 1) * 0.8 * Math.exp(-i / 300);
    }
  }
  return data;
};
/** Where a frequency sits on the band scale, 0 to 1. */
const pitchOf = (hertz: number) => Math.log(hertz / LOWEST_HZ) / Math.log(HIGHEST_HZ / LOWEST_HZ);
const loudestBand = (map: SoundMap, column: number) => {
  const levels = map.spectrum.subarray(column * BANDS, (column + 1) * BANDS);
  return levels.indexOf(Math.max(...levels));
};

describe('levels', () => {
  it('measures a sine: peak is its level, RMS is level over root two', () => {
    const map = extract([sine(1, RATE, 1000, 0.5)], RATE);
    expect(map.peak).toBeCloseTo(0.5, 4);
    expect(map.rms).toBeCloseTo(0.5 / Math.SQRT2, 5);
    expect(map.duration).toBe(1);
    for (const value of map.rmsEnvelope) expect(value).toBeCloseTo(0.5 / Math.SQRT2, 1);
  });

  it('measures silence as zero, which is minus infinity dBFS', () => {
    const map = extract([new Float32Array(RATE)], RATE);
    expect(map.peak).toBe(0);
    expect(map.rms).toBe(0);
    expect(toDecibels(map.peak)).toBe(Number.NEGATIVE_INFINITY);
    expect(map.spectrum.every((value) => value === 0)).toBe(true);
    expect(map.onsets).toEqual([]);
    expect(map.tempo).toBeNull();
  });

  it('puts an impulse in exactly one column, whatever its sign', () => {
    const data = new Float32Array(RATE);
    data[24_600] = -1;
    const map = extract([data], RATE);
    const hits = [...map.peakEnvelope.entries()].filter(([, value]) => value > 0);
    expect(hits).toEqual([[Math.floor((24_600 / RATE) * COLUMNS), 1]]);
    expect(map.rms).toBeCloseTo(Math.sqrt(1 / RATE), 8);
  });

  it('does not cancel opposite phases', () => {
    const left = sine(1, RATE, 440, 0.8);
    const right = left.map((value) => -value);
    const stereo = extract([left, right], RATE);
    const mono = extract([left], RATE);
    expect(stereo.peak).toBe(mono.peak);
    expect(stereo.rms).toBeCloseTo(mono.rms, 10);
    expect(loudestBand(stereo, 1000)).toBe(loudestBand(mono, 1000));
    expect(stereo.correlation[1000]).toBeCloseTo(-1, 3);
    expect(mono.correlation[1000]).toBe(1);
  });

  it('takes peak from the louder channel and averages energy over both', () => {
    const map = extract([new Float32Array(RATE).fill(0.6), new Float32Array(RATE)], RATE);
    expect(map.peak).toBeCloseTo(0.6, 6);
    expect(map.rms).toBeCloseTo(0.6 / Math.SQRT2, 6);
    expect(map.balance[1000]).toBeLessThan(-0.9);
  });

  it.each([1, 7, 500, COLUMNS - 1, COLUMNS + 1])('leaves no holes in a %i frame clip', (n) => {
    const map = extract([new Float32Array(n).fill(0.25)], RATE);
    expect(map.rms).toBeCloseTo(0.25, 10);
    expect(map.peakEnvelope.every((value) => value === 0.25)).toBe(true);
  });

  it('reads NaN and infinity as silence', () => {
    const map = extract([Float32Array.of(Number.NaN, 0.5, Number.POSITIVE_INFINITY, 0)], RATE);
    expect(map.peak).toBe(0.5);
    expect(map.rms).toBeCloseTo(0.25, 10);
    for (const track of [map.spectrum, map.centroid, map.flux, map.chroma, map.balance]) {
      expect(track.every(Number.isFinite)).toBe(true);
    }
  });

  it('refuses audio without samples and impossible rates', () => {
    expect(() => extract([], RATE)).toThrow(EmptyAudioError);
    expect(() => extract([new Float32Array(0)], RATE)).toThrow(EmptyAudioError);
    expect(() => extract([new Float32Array(8)], 0)).toThrow(RangeError);
  });
});

describe('pitch', () => {
  it.each([65, 220, 1000, 4000, 12_000])('puts %i Hz in the band it belongs to', (hertz) => {
    const map = extract([sine(2, RATE, hertz, 0.5)], RATE);
    const band = (loudestBand(map, 1000) + 0.5) / BANDS;
    expect(Math.abs(band - pitchOf(hertz))).toBeLessThan(hertz < 100 ? 0.04 : 0.02);
  });

  it('puts the same pitch in the same band at other sample rates', () => {
    const bands = [16_000, 32_000, 48_000].map((rate) =>
      loudestBand(extract([sine(2, rate, 880, 0.5)], rate), 1000),
    );
    expect(Math.max(...bands) - Math.min(...bands)).toBeLessThanOrEqual(1);
  });

  it.each([44_100, 48_000])('names every note from C3 to B6 at %i Hz', (rate) => {
    const notes = Array.from({ length: 48 }, (_, i) => 48 + i);
    const scale = notes.map((note) => sine(0.4, rate, 440 * 2 ** ((note - 69) / 12), 0.5));
    const { chroma } = extract([join(...scale)], rate);
    const heard = notes.map((_, i) => {
      const column = Math.floor(((i + 0.5) / notes.length) * COLUMNS);
      const classes = [...chroma.subarray(column * 12, (column + 1) * 12)];
      return classes.indexOf(Math.max(...classes));
    });
    expect(heard).toEqual(notes.map((note) => note % 12));
  });
});

describe('streaming', () => {
  it.each([1000, 4096, 100_003])('gives the whole-file result from %i frame chunks', (size) => {
    const left = join(clicks(3, 120), noise(2, 0.2));
    const right = join(sine(3, RATE, 330, 0.4), noise(2, 0.3, 5));
    const streamed = new Extractor(left.length, 2, RATE);
    for (let start = 0; start < left.length; start += size) {
      streamed.push([left.slice(start, start + size), right.slice(start, start + size)]);
    }
    expect(streamed.finish()).toEqual(extract([left, right], RATE));
  });

  it('keeps its seed through the tiny differences between decoders', () => {
    for (const id of DEMO_IDS) {
      const sound = renderDemo(id).map((channel) => channel.subarray(0, DEMO_RATE * 6));
      const { seed } = extract(sound, DEMO_RATE);
      for (const other of [3, 7, 11]) {
        const hiss = noise(Math.ceil((DEMO_RATE * 6) / RATE), 5e-5, other);
        const decoded = sound.map((data) => data.map((value, i) => value + (hiss[i] as number)));
        expect(extract(decoded, DEMO_RATE).seed, `${id} ${other}`).toBe(seed);
      }
    }
  });

  it('gives the same result every time, and another seed for another sound', () => {
    const data = noise(1, 0.4);
    expect(extract([data], RATE)).toEqual(extract([data], RATE));
    expect(extract([noise(1, 0.4, 2)], RATE).seed).not.toBe(extract([data], RATE).seed);
  });
});

describe('events', () => {
  it('finds every attack of a click track, on time', () => {
    const map = extract([clicks(8, 120)], RATE);
    expect(map.onsets).toHaveLength(16);
    // The first one falls on the very first sample.
    expect(map.onsets[0]?.time).toBeLessThan(0.002);
    for (const { time } of map.onsets) {
      const beat = (time * 8) / 0.5;
      expect(Math.abs(beat - Math.round(beat)) * 0.5).toBeLessThan(0.03);
    }
  });

  it('counts every attack in a very busy file', () => {
    const data = new Float32Array(RATE * 200);
    for (let hit = 0; hit < 1600; hit++) data.fill(0.8, hit * 5512, hit * 5512 + 40);
    expect(extract([data], RATE).onsets).toHaveLength(1600);
  });

  it('does not let a file cut from running music drown its real attacks', () => {
    const bed = sine(4, RATE, 220, 0.5);
    const hits = clicks(4, 120);
    const running = extract([bed.map((value, i) => value + (hits[i] as number))], RATE);
    expect(running.onsets.length).toBeGreaterThanOrEqual(8);
    for (const { strength } of running.onsets) expect(strength).toBeGreaterThan(0.3);
  });

  it.each([
    ['a held tone', () => sine(6, RATE, 220, 0.5)],
    [
      'a slow swell',
      () => sine(6, RATE, 220).map((v, i) => v * Math.sin((Math.PI * i) / (6 * RATE))),
    ],
  ])('hears no attacks inside %s', (_, make) => {
    const inside = extract([make()], RATE).onsets.filter(({ time }) => time > 0.05);
    expect(inside).toEqual([]);
  });

  it('hears one struck note at the very start of a file', () => {
    const bell = sine(3, RATE, 440, 0.8).map((value, i) => value * Math.exp((-3 * i) / RATE));
    const { onsets } = extract([bell], RATE);
    expect(onsets).toHaveLength(1);
    expect(onsets[0]?.time).toBeLessThan(0.01);
  });

  it('takes the flicker of loud noise for next to nothing', () => {
    for (const seed of [1, 2, 3]) {
      expect(extract([noise(6, 0.3, seed)], RATE).onsets.length).toBeLessThanOrEqual(3);
    }
  });

  it.each([0.5, 0.05])('hears soft attacks at level %f', (level) => {
    const data = new Float32Array(RATE * 5);
    for (let hit = 0; hit < 8; hit++) {
      const overtones = [1, 2, 3].map((n) => sine(0.5, RATE, 220 * n, level / n ** 1.4));
      const note = Float32Array.from({ length: RATE / 2 }, (_, i) => {
        const envelope = Math.min(1, i / (0.04 * RATE)) * Math.exp((-12 * i) / RATE);
        return envelope * overtones.reduce((sum, tone) => sum + (tone[i] as number), 0);
      });
      data.set(note, Math.round((0.4 + hit * 0.55) * RATE));
    }
    const { length } = extract([data], RATE).onsets;
    expect(length).toBeGreaterThanOrEqual(8);
    expect(length).toBeLessThanOrEqual(9);
  });

  it('places an attack left or right, low or high', () => {
    const quiet = new Float32Array(RATE * 2);
    const at = (hertz: number) => {
      const data = quiet.slice();
      const burst = sine(0.3, RATE, hertz, 0.8).map((v, i) => v * Math.exp(-i / 4000));
      data.set(burst, RATE);
      return data;
    };
    const [low] = extract([at(90), quiet], RATE).onsets;
    const [high] = extract([quiet, at(6000)], RATE).onsets;
    expect(low?.pan).toBeLessThan(-0.8);
    expect(high?.pan).toBeGreaterThan(0.8);
    expect(low?.pitch).toBeLessThan((high?.pitch ?? 0) - 0.3);
  });

  it.each([90, 124, 150])('finds a pulse of %i BPM, or its half or double', (bpm) => {
    const found = extract([clicks(16, bpm)], RATE).tempo;
    expect(found).not.toBeNull();
    const ratio = (found?.bpm ?? 0) / bpm;
    expect(Math.min(...[0.5, 1, 2].map((r) => Math.abs(ratio / r - 1)))).toBeLessThan(0.002);
  });

  it('gives no pulse for sound that has none', () => {
    expect(extract([noise(12, 0.3)], RATE).tempo).toBeNull();
    expect(extract([sine(12, RATE, 200, 0.5)], RATE).tempo).toBeNull();
  });

  it('puts a section boundary where the sound changes', () => {
    const map = extract([join(sine(10, RATE, 110, 0.5), noise(10, 0.3))], RATE);
    expect(map.sections[0]).toBe(0);
    expect(map.sections.at(-1)).toBe(1);
    expect(map.sections.some((time) => Math.abs(time - 0.5) < 0.03)).toBe(true);
  });
});

it('stays the same size however long the sound is', () => {
  const size = (map: SoundMap) =>
    Object.values(map).reduce((sum, v) => sum + (ArrayBuffer.isView(v) ? v.byteLength : 0), 0);
  const [short, long] = [extract([noise(1, 0.3)], RATE), extract([noise(30, 0.3)], RATE)];
  expect(size(long)).toBe(size(short));
  expect(long.figures).toHaveLength(FIGURES * FIGURE_POINTS * 2);
});
