import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FEATURES, repetition } from '../src/art/features.ts';
import { Passage } from '../src/art/passage.ts';
import { DEMO_RATE } from '../src/audio/demos.ts';
import { extract } from '../src/audio/extract.ts';
import {
  BANDS,
  COLUMNS,
  DEPTH_DB,
  HIGHEST_HZ,
  LOWEST_HZ,
  type SoundMap,
  toDecibels,
} from '../src/audio/soundmap.ts';
import {
  beats,
  chord,
  clipped,
  harmonic,
  hits,
  impulse,
  join,
  mix,
  noteHz,
  pink,
  pure,
  RATE,
  scale,
  scattered,
  silence,
  sweep,
  swung,
  tone,
  white,
} from './support/signals.ts';
import { DEMO_IDS, demoMap } from './support/sounds.ts';
import { renderStudy } from './support/studies.ts';

/**
 * Every measurement against signals whose answer is known. The accuracy they
 * show is written down in docs/analysis.md, so change both together.
 */
const measure = (...channels: Float32Array[]) => extract(channels, RATE);
const gain = (decibels: number) => 10 ** (decibels / 20);
const MIDDLE = COLUMNS / 2;

const mean = (values: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i] as number;
  return sum / values.length;
};
/** Largest distance between a track and what it should be at the middle of each column. */
const furthest = (track: Float32Array, want: (time: number) => number, from = 0, to = 1) => {
  let most = 0;
  for (let c = Math.ceil(from * COLUMNS); c < Math.floor(to * COLUMNS); c++) {
    most = Math.max(most, Math.abs((track[c] as number) - want((c + 0.5) / COLUMNS)));
  }
  return most;
};

/** The band scale, 0 to 1, is this many semitones long. */
const SEMITONES = 12 * Math.log2(HIGHEST_HZ / LOWEST_HZ);
const pitchOf = (hertz: number) => Math.log(hertz / LOWEST_HZ) / Math.log(HIGHEST_HZ / LOWEST_HZ);
const loudestPitch = ({ spectrum }: SoundMap, column = MIDDLE) => {
  const levels = spectrum.subarray(column * BANDS, (column + 1) * BANDS);
  return (levels.indexOf(Math.max(...levels)) + 0.5) / BANDS;
};
/** Decibels under the loudest cell of the file, read at the band of a frequency. */
const levelAt = ({ spectrum }: SoundMap, hertz: number, column = MIDDLE) => {
  const band = Math.floor(pitchOf(hertz) * BANDS);
  const near = spectrum.subarray(column * BANDS + band - 1, column * BANDS + band + 2);
  return (Math.max(...near) - 1) * DEPTH_DB;
};

/** The whole map as 1.x knew it. Newer measurements are not in here. */
function fingerprint(map: SoundMap): string {
  const hash = createHash('sha256');
  const { frames, channels, duration, peak, rms, peakEnvelope, rmsEnvelope, spectrum } = map;
  const { centroid, flux, chroma, correlation, balance, onsets, tempo, sections } = map;
  hash.update(JSON.stringify([frames, channels, duration, peak, rms, onsets, tempo, sections]));
  hash.update(String(map.seed));
  const tracks = [peakEnvelope, rmsEnvelope, spectrum, centroid, flux, chroma, correlation];
  for (const track of [...tracks, balance, map.figures]) hash.update(track);
  return hash.digest('hex').slice(0, 20);
}

it('measures the built-in pieces and ordinary music exactly as 1.1.0 did', () => {
  const start = (id: 'jazz' | 'rock') =>
    extract(
      renderStudy(id).map((data) => data.subarray(0, DEMO_RATE * 12)),
      DEMO_RATE,
    );
  const maps = [...DEMO_IDS.map(demoMap), start('jazz'), start('rock')];
  // Links hold settings and not the sound, so any difference here changes sheets people shared.
  expect(maps.map(fingerprint)).toEqual([
    'e0cc43c71069d817f7eb',
    '737a0efbd8efe4e4590e',
    'c5b2be860ed9dea503da',
    'cfb415536c4bf599aa42',
    'cf3dddfad98e211769ee',
  ]);
});

describe('levels', () => {
  it('reads peak and RMS of a tone, of noise and of an offset', () => {
    const sine = measure(pure(1, 1000));
    expect(toDecibels(sine.rms)).toBeCloseTo(toDecibels(0.5 / Math.SQRT2), 3);
    expect(toDecibels(measure(white(2)).rms)).toBeCloseTo(toDecibels(0.5 / Math.sqrt(3)), 1);
    const offset = measure(pure(1, 440, 0.2).map((value) => value + 0.3));
    expect(offset.peak).toBeCloseTo(0.5, 3);
    expect(offset.rms).toBeCloseTo(Math.sqrt(0.3 ** 2 + 0.2 ** 2 / 2), 4);
    expect(offset.onsets).toHaveLength(1);
    expect(Math.abs(loudestPitch(offset) - pitchOf(440)) * SEMITONES).toBeLessThan(1);
  });

  it('follows a known envelope within a fifth of a decibel', () => {
    const { rmsEnvelope } = measure(pure(4, 500, 1).map((value, i) => (value * i) / (4 * RATE)));
    const error = furthest(
      rmsEnvelope.map(toDecibels),
      (time) => toDecibels(time / Math.SQRT2),
      0.02,
    );
    expect(error).toBeLessThan(0.2);
  });

  it('takes a clipped tone for what is left of it', () => {
    const map = measure(clipped(pure(1, 200, 100)));
    expect(map.peak).toBe(1);
    expect(toDecibels(map.rms)).toBeGreaterThan(-0.1);
  });

  it('averages over all channels, and takes left and right from the first two', () => {
    const six = Array.from({ length: 6 }, (_, c) => (c === 2 ? pure(1, 440, 0.6) : silence(1)));
    const map = measure(...six);
    expect(map.channels).toBe(6);
    expect(map.peak).toBeCloseTo(0.6, 3);
    expect(map.rms).toBeCloseTo(0.6 / Math.SQRT2 / Math.sqrt(6), 4);
    expect([map.balance[MIDDLE], map.correlation[MIDDLE]]).toEqual([0, 1]);
  });
});

describe('spectrum', () => {
  /** One tone after another in one file, and how far off each is read, in semitones. */
  const misread = (tones: readonly number[], rate: number) => {
    const map = extract([join(...tones.map((hertz) => pure(0.7, hertz, 0.5, rate)))], rate);
    return tones.map((hertz, i) => {
      const column = Math.floor(((i + 0.5) / tones.length) * COLUMNS);
      const error = (pitch: number) => Math.abs(pitch - pitchOf(hertz)) * SEMITONES;
      return [error(loudestPitch(map, column)), error(map.centroid[column] as number)] as const;
    });
  };

  it.each([8000, 22_050, 44_100, 48_000])('puts tones in their band at %i Hz', (rate) => {
    const tones = [170, 311, 700, 1234, 2600, 3500, 7000, 11_000, 15_000];
    for (const [band, centroid] of misread(
      tones.filter((hertz) => hertz < rate * 0.45),
      rate,
    )) {
      expect(band).toBeLessThan(1);
      expect(centroid).toBeLessThan(0.6);
    }
  });

  it('places the lowest notes within four semitones, because FFT bins are wider than bands', () => {
    for (const [band] of misread([40, 55, 80, 110], 48_000)) expect(band).toBeLessThan(4);
  });

  it('follows a sweep', () => {
    const map = measure(sweep(6, 100, 12_000));
    for (let column = 80; column < COLUMNS - 80; column += 16) {
      const want = pitchOf(100 * 120 ** ((column + 0.5) / COLUMNS));
      expect(Math.abs(loudestPitch(map, column) - want) * SEMITONES).toBeLessThan(1.5);
    }
  });

  it('keeps the distance between a loud and a quiet tone', () => {
    for (const under of [6, 20, 40, 60]) {
      const map = measure(mix(pure(1, 1000, 0.4), pure(1, 5000, 0.4 * gain(-under))));
      expect(levelAt(map, 1000)).toBeCloseTo(0, 2);
      expect(levelAt(map, 5000)).toBeCloseTo(-under, 0);
    }
  });

  it('shows pink noise level and white noise rising by 3 dB an octave', () => {
    const slope = ({ spectrum }: SoundMap) => {
      const from = Math.ceil(pitchOf(200) * BANDS);
      const count = Math.floor(pitchOf(12_000) * BANDS) - from;
      let top = 0;
      let base = 0;
      for (let k = 0; k < count; k++) {
        const across = k - (count - 1) / 2;
        let level = 0;
        for (let c = 0; c < COLUMNS; c++) level += spectrum[c * BANDS + from + k] as number;
        top += (across * level * DEPTH_DB) / COLUMNS;
        base += across * across;
      }
      return ((top / base) * BANDS * 12) / SEMITONES;
    };
    expect(Math.abs(slope(measure(pink(4))))).toBeLessThan(0.4);
    expect(Math.abs(slope(measure(white(4))) - 3.01)).toBeLessThan(0.4);
  });

  it.each([[[60, 64, 67]], [[57, 60, 64]], [[62, 65, 69, 72]], [[55, 59, 62, 65]]])(
    'hears the notes %j of a chord',
    (notes) => {
      const { chroma } = measure(chord(1, notes));
      const levels = [...chroma.subarray(MIDDLE * 12, (MIDDLE + 1) * 12)];
      const ranked = levels
        .map((_, i) => i)
        .sort((a, b) => (levels[b] as number) - (levels[a] as number));
      const heard = ranked.slice(0, notes.length).sort((a, b) => a - b);
      expect(heard).toEqual(notes.map((note) => note % 12).sort((a, b) => a - b));
    },
  );
});

describe('attacks', () => {
  /** Every found attack paired with the true one it belongs to, or null. */
  const compare = (map: SoundMap, times: readonly number[], within: number) => {
    const found = map.onsets.map(({ time }) => time * map.duration);
    const errors = times.flatMap((time) => {
      const near = found.map((at) => at - time).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
      return near !== undefined && Math.abs(near) <= within ? [near] : [];
    });
    return { found: found.length, matched: errors.length, bias: mean(errors) };
  };

  it.each(['click', 'drum', 'note'] as const)('finds each %s of an uneven rhythm', (kind) => {
    const times = scattered(10, 4, 3);
    const { found, matched, bias } = compare(measure(hits(10, times, kind)), times, 0.012);
    expect([found, matched]).toEqual([times.length, times.length]);
    expect(Math.abs(bias)).toBeLessThan(0.004);
  });

  it('places them early at low sample rates, where the window is longer', () => {
    const times = beats(8, 120);
    const at = (rate: number) =>
      compare(extract([hits(8, times, 'drum', 0.7, rate)], rate), times, 0.07);
    for (const [rate, most] of [
      [48_000, 0.004],
      [22_050, 0.016],
      [11_025, 0.04],
      [8000, 0.06],
    ] as const) {
      const { found, matched, bias } = at(rate);
      expect([found, matched], `${rate}`).toEqual([times.length, times.length]);
      expect(Math.abs(bias), `${rate}`).toBeLessThan(most);
    }
  });

  it('finds one for a single impulse and none for what has none', () => {
    const { onsets } = measure(impulse(2, 1));
    expect(onsets).toHaveLength(1);
    expect(Math.abs((onsets[0]?.time as number) * 2 - 1)).toBeLessThan(0.012);
    const inside = (map: SoundMap) => map.onsets.filter(({ time }) => time > 0.02);
    expect(inside(measure(sweep(4, 100, 8000)))).toEqual([]);
    expect(inside(measure(harmonic(3, 220, 12)))).toEqual([]);
  });
});

describe('quiet files', () => {
  const kept = [renderStudy('jazz')[0].subarray(0, DEMO_RATE * 10)];
  const at = (peak: number) => {
    const most = kept[0]?.reduce((a, b) => Math.max(a, Math.abs(b)), 0) as number;
    return extract(
      kept.map((data) => scale(data, gain(peak) / most)),
      DEMO_RATE,
    );
  };
  const full = at(0);

  it('have the attacks of the same sound at full scale', () => {
    expect(full.onsets.length).toBeGreaterThan(20);
    for (const peak of [-40, -60, -90]) {
      const quiet = at(peak);
      expect(quiet.onsets.length, `${peak} dBFS`).toBe(full.onsets.length);
      quiet.onsets.forEach(({ time, strength }, i) => {
        expect(time).toBe(full.onsets[i]?.time);
        expect(strength).toBeCloseTo(full.onsets[i]?.strength as number, 3);
      });
      expect(
        furthest(quiet.flux, (time) => full.flux[Math.floor(time * COLUMNS)] as number),
      ).toBeLessThan(1e-3);
      expect(quiet.seed).toBe(full.seed);
    }
  });

  it('are lifted little by little, so the limit makes no jump', () => {
    const [above, below, lower] = [-23.9, -24.2, -30].map((peak) => at(peak).onsets.length);
    expect(above).toBeLessThan(full.onsets.length);
    expect(Math.abs((above as number) - (below as number))).toBeLessThanOrEqual(1);
    expect(lower).toBe(full.onsets.length);
  });
});

describe('tempo', () => {
  it.each([
    [60, 60],
    [90, 90],
    [120, 120],
    [128, 128],
    [174, 174],
    // Past 180 the half is nearer to 120.
    [185, 92.5],
  ])('reads %i BPM as %f', (bpm, want) => {
    const { tempo } = measure(hits(16, beats(16, bpm)));
    expect(Math.abs((tempo?.bpm as number) - want)).toBeLessThan(0.05);
    expect(tempo?.confidence).toBeGreaterThan(0.7);
  });

  it('follows the beat of a swung rhythm, not its eighths', () => {
    expect(measure(hits(16, swung(16, 120))).tempo?.bpm).toBeCloseTo(120, 1);
  });

  it('is less sure of a loose beat, and silent about a very loose one', () => {
    const spread = scattered(40, 1, 5);
    const loose = (seconds: number) =>
      measure(
        hits(
          20,
          beats(20, 120, 0.2).map(
            (t, i) => t + (((spread[i % spread.length] as number) % 1) * 2 - 1) * seconds,
          ),
        ),
      ).tempo;
    const [tight, slack] = [loose(0.005), loose(0.02)];
    expect(tight?.bpm).toBeCloseTo(120, 0);
    expect(slack?.confidence ?? 0).toBeLessThan((tight?.confidence as number) - 0.1);
    expect(loose(0.06)).toBeNull();
  });

  it('gives one of two tempos, with less confidence', () => {
    const times = [...beats(15, 100), ...beats(15, 140).map((time) => time + 15)];
    const { tempo } = measure(hits(30, times));
    expect(
      Math.min(Math.abs((tempo?.bpm ?? 0) - 100), Math.abs((tempo?.bpm ?? 0) - 140)),
    ).toBeLessThan(0.1);
    expect(tempo?.confidence).toBeLessThan(0.65);
  });

  it('is not claimed for attacks without a pulse', () => {
    for (const perSecond of [1, 3, 8]) {
      for (const seed of [1, 2, 3]) {
        const { tempo } = measure(hits(10, scattered(10, perSecond, seed)));
        expect(tempo, `${perSecond} a second, ${seed}`).toBeNull();
      }
    }
  });

  it('is not claimed for a solo voice, whose vibrato repeats as well', () => {
    const map = extract(renderStudy('voice'), DEMO_RATE);
    expect(map.onsets.length).toBeGreaterThanOrEqual(8);
    expect(map.tempo).toBeNull();
  });
});

describe('sections', () => {
  it('start where the sound changes', () => {
    const parts = [
      chord(8, [57, 61, 64]),
      white(8, 0.2),
      chord(8, [57, 61, 64]),
      pure(8, 3000, 0.3),
    ];
    const { sections, duration } = measure(join(...parts));
    expect(sections).toHaveLength(5);
    sections.forEach((at, i) => {
      expect(Math.abs(at * duration - i * 8)).toBeLessThan(0.2);
    });
  });

  it('are not invented in a steady sound', () => {
    for (const steady of [pure(12, 220), white(12), hits(12, beats(12, 120))]) {
      expect(measure(steady).sections).toEqual([0, 1]);
    }
  });
});

describe('stereo', () => {
  const tones = pure(1, 8000);
  const silent = silence(1);
  it.each([
    ['only left', tones, silent, -1, 0],
    ['only right', silent, tones, 1, 0],
    ['right at half the level', tones, scale(tones, 0.5), -0.6, 1],
    ['inverted', tones, scale(tones, -1), 0, -1],
    [
      'a sixth of a turn apart',
      tones,
      tone(1, (t) => 0.5 * Math.sin(Math.PI * (16_000 * t + 1 / 3))),
      0,
      0.5,
    ],
    ['unrelated', white(1, 0.5, 1), white(1, 0.5, 2), 0, 0],
  ])('reads %s', (_, left, right, balance, correlation) => {
    const map = measure(left, right);
    expect(Math.abs(mean(map.balance) - balance)).toBeLessThan(0.02);
    expect(Math.abs(mean(map.correlation) - correlation)).toBeLessThan(0.02);
  });

  it('follows a slow pan', () => {
    const sound = white(4);
    const turn = (i: number) => ((i + 0.5) / sound.length) * (Math.PI / 2);
    const { balance } = measure(
      sound.map((value, i) => value * Math.cos(turn(i))),
      sound.map((value, i) => value * Math.sin(turn(i))),
    );
    expect(furthest(balance, (time) => -Math.cos(time * Math.PI))).toBeLessThan(0.001);
  });

  it('draws a quarter turn between left and right as a circle', () => {
    const { figures } = measure(
      pure(1, 200),
      tone(1, (t) => 0.5 * Math.cos(Math.PI * 400 * t)),
    );
    for (let i = 0; i < figures.length; i += 2) {
      const radius = Math.hypot(figures[i] as number, figures[i + 1] as number);
      expect(Math.abs(radius - 0.5)).toBeLessThan(0.002);
    }
  });
});

describe('noisiness', () => {
  const noisiness = (...channels: Float32Array[]) =>
    mean(measure(...channels).noisiness as Float32Array);

  /** One sound after another in one file. */
  const inTurn = (sounds: Float32Array[], rate = RATE) => {
    const track = extract([join(...sounds)], rate).noisiness as Float32Array;
    const size = COLUMNS / sounds.length;
    return sounds.map((_, k) => mean(track.subarray((k + 0.2) * size, (k + 0.8) * size)));
  };

  it('is near zero for anything pitched', () => {
    const pitched = [pure(1, 1000), pure(1, 60), harmonic(1, 110, 30), sweep(1, 200, 400)];
    for (const share of inTurn(pitched)) expect(share).toBeLessThan(0.03);
    expect(noisiness(chord(1, [60, 64, 67]))).toBeLessThan(0.08);
    expect(noisiness(silence(0.2))).toBe(0);
  });

  it('is high for noise of any colour, in mono and in stereo', () => {
    const [flat, soft] = inTurn([white(1), pink(1)]);
    expect(flat).toBeGreaterThan(0.88);
    expect(soft).toBeGreaterThan(0.7);
    expect(noisiness(white(1, 0.5, 1), white(1, 0.5, 2))).toBeGreaterThan(0.88);
  });

  it('rises with the share of noise and does not depend on level or sample rate', () => {
    const voice = harmonic(1, 220, 20, 0.05);
    const hiss = white(1, Math.sqrt(3 * mean(voice.map((value) => value ** 2))));
    const ladder = [20, 10, 0, -10, -20].map((over) => mix(voice, scale(hiss, gain(-over))));
    const shares = inTurn(ladder);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares[0]).toBeLessThan(0.1);
    expect(Math.abs((shares[2] as number) - 0.53)).toBeLessThan(0.06);
    expect(shares[4]).toBeGreaterThan(0.85);
    inTurn(ladder.map((sound) => scale(sound, 1e-3))).forEach((share, i) => {
      expect(share).toBeCloseTo(shares[i] as number, 4);
    });
    for (const rate of [8000, 48_000]) {
      expect(inTurn([white(1, 0.5, 1, rate)], rate)[0], `${rate}`).toBeGreaterThan(0.85);
    }
  });

  it('steers with noise that is heard, not with the hiss in a pause', () => {
    const [note, breath] = [harmonic(1, 220, 12, 0.4), white(1, 0.1)];
    const sound = join(note, silence(1), breath, silence(1));
    const map = measure(mix(sound, white(4, gain(-60))));
    const read = FEATURES.noisiness.read(new Passage(map));
    const [held, pause, breathed] = [0.125, 0.375, 0.625].map(read);
    expect(held).toBeLessThan(0.05);
    expect(pause).toBeLessThan(0.05);
    expect(breathed).toBeGreaterThan(0.85);
    // The map itself keeps what was measured.
    expect(map.noisiness?.[Math.floor(0.375 * COLUMNS)]).toBeGreaterThan(0.8);
  });

  it('reads as nothing from a map that does not have it', () => {
    const { noisiness: _, ...older } = measure(white(0.2));
    expect(FEATURES.noisiness.read(new Passage(older))(0.5)).toBe(0);
  });
});

describe('repetition', () => {
  /** Mean over the middle of each equal part, away from the changes between them. */
  const parts = (count: number, sound: Float32Array) => {
    const track = repetition(new Passage(measure(sound)));
    const size = track.length / count;
    return Array.from({ length: count }, (_, k) =>
      mean(track.subarray(Math.ceil((k + 0.2) * size), Math.floor((k + 0.8) * size))),
    );
  };
  const [a, b, c, d] = [
    chord(3, [57, 61, 64]),
    white(3, 0.2),
    chord(3, [43, 50, 58, 65]),
    pure(3, 3000, 0.3),
  ];

  it('is one for a part that comes back and near zero for those that do not', () => {
    const [first, once, again, other, third, last] = parts(6, join(a, b, a, c, a, d));
    for (const value of [first, again, third]) expect(value).toBeGreaterThan(0.95);
    for (const value of [once, other, last]) expect(value).toBeLessThan(0.15);
    for (const value of parts(4, join(a, b, c, d))) expect(value).toBeLessThan(0.15);
  });

  it('is high for a beat and zero for a held sound', () => {
    expect(Math.min(...parts(3, hits(12, beats(12, 120))))).toBeGreaterThan(0.95);
    expect(Math.max(...parts(3, pure(8, 220)), ...parts(3, silence(8)))).toBeLessThan(0.01);
    expect(Math.max(...parts(3, white(8)))).toBeLessThan(0.25);
  });
});

it('names the notes of a melody whatever the length of the file', () => {
  const notes = [60, 67, 64, 72, 62];
  const { chroma } = measure(join(...notes.map((note) => harmonic(0.12, noteHz(note), 3))));
  notes.forEach((note, i) => {
    const column = Math.floor(((i + 0.5) / notes.length) * COLUMNS);
    const levels = [...chroma.subarray(column * 12, (column + 1) * 12)];
    expect(levels.indexOf(Math.max(...levels))).toBe(note % 12);
  });
});
