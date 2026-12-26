import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALL_FAMILIES, type FamilyId } from '../src/art/families.ts';
import { FEATURE_IDS, FEATURES } from '../src/art/features.ts';
import { generate } from '../src/art/generate.ts';
import { threeInks } from '../src/art/inks.ts';
import { Passage } from '../src/art/passage.ts';
import { Extractor, extract } from '../src/audio/extract.ts';
import { AudioImportError, importAudio, LIMITS } from '../src/audio/import.ts';
import { createRandom } from '../src/audio/random.ts';
import type { SoundMap } from '../src/audio/soundmap.ts';
import { PRESETS } from '../src/v1/presets.ts';
import {
  clipped,
  hits,
  impulse,
  join,
  pure,
  RATE,
  scale,
  silence,
  white,
} from './support/signals.ts';
import { encodeWav } from './support/wav.ts';

/** The numbers of a map that are not finite, by name. */
function broken(map: SoundMap): string[] {
  const { tempo, onsets, sections } = map;
  const loose = {
    onsets: onsets.flatMap(({ time, strength, pitch, pan }) => [time, strength, pitch, pan]),
    tempo: tempo ? [tempo.bpm, tempo.confidence] : [],
    sections,
  };
  return Object.entries({ ...map, ...loose }).flatMap(([name, value]) => {
    const list = typeof value === 'number' ? [value] : (value as ArrayLike<number>);
    for (let i = 0; i < list.length; i++) if (!Number.isFinite(list[i])) return [name];
    return [];
  });
}

/** What a damaged float WAV decodes to: every pattern of bits, up to the largest numbers there are. */
const junk = () => {
  const random = createRandom(4);
  return new Float32Array(Uint32Array.from({ length: 9000 }, () => random() * 2 ** 32).buffer);
};
const odd: [string, Float32Array[], number][] = [
  ['silence', [silence(0.5)], RATE],
  ['one sample', [Float32Array.of(0.5)], RATE],
  ['20 ms', [pure(0.02, 440)], RATE],
  ['a constant', [silence(0.3).fill(1)], RATE],
  ['one impulse', [impulse(0.5, 0.2)], RATE],
  ['random bits', [junk()], RATE],
  ['only NaN', [silence(0.3).fill(Number.NaN)], RATE],
  ['denormal numbers', [silence(0.3).fill(1e-44)], RATE],
  ['the highest tone there is', [silence(0.3).map((_, i) => (i % 2 ? 1 : -1))], RATE],
  ['a badly clipped tone', [clipped(pure(0.3, 220, 9))], RATE],
  ['only a left channel', [pure(0.3, 440), silence(0.3)], RATE],
  ['opposite channels', [pure(0.3, 440), scale(pure(0.3, 440), -1)], RATE],
  ['channels of unequal length', [white(0.3), white(0.1)], RATE],
  ['six channels', [1, 2, 3, 4, 5, 6].map((seed) => white(0.3, 0.3, seed)), RATE],
  ['32 channels', Array.from({ length: 32 }, (_, seed) => white(0.05, 0.3, seed)), RATE],
  ['8 kHz', [white(0.5, 0.5, 1, 8000)], 8000],
  ['192 kHz', [white(0.2, 0.5, 1, 192_000)], 192_000],
  ['one sound after a long silence', [join(silence(7), hits(0.5, [0.1]))], RATE],
];

describe('odd sounds', () => {
  const maps = new Map<string, SoundMap>();
  const mapOf = (name: string) => {
    const [, channels, rate] = odd.find(([id]) => id === name) as (typeof odd)[number];
    const map = maps.get(name) ?? extract(channels, rate);
    maps.set(name, map);
    return map;
  };
  const names = odd.map(([name]) => name);
  const ranges = [
    { from: 0, to: 1 },
    { from: 0.3, to: 0.3001 },
    { from: 0.5, to: 0.5 },
  ];

  it.each(names)('measures %s as finite numbers', (name) => {
    const map = mapOf(name);
    expect(broken(map)).toEqual([]);
    for (const range of ranges) {
      for (const id of FEATURE_IDS) {
        const read = FEATURES[id].read(new Passage(map, range));
        for (const time of [0, 0.4, 1]) {
          const value = read(time);
          expect(value >= 0 && value <= 1, `${id}: ${value}`).toBe(true);
        }
      }
    }
  });

  /** One of each way of reading the sound: grid, attacks, chroma, likeness, figures, tempo, sections. */
  const shown = [
    ['strata', 0],
    ['orbit', 0],
    ['score', 0],
    ['phase', 0],
    ['field', 1],
    ['chord', 0],
    ['pulse', 0],
    ['diagram', 0],
  ] as const;

  it.each(names)('draws %s with finite coordinates', (name) => {
    const map = mapOf(name);
    for (const [id, index] of shown) {
      const family = ALL_FAMILIES.find((item) => item.id === id);
      const form = family?.forms[index];
      if (!family || !form) throw new Error(`No form ${index} in ${id}.`);
      const preset = PRESETS.find(({ look }) => look.family === id && look.form === form.id);
      const look = preset?.look ?? form.start;
      if (!look) throw new Error(`Nothing to draw ${id} ${form.id} with.`);
      for (const range of ranges) {
        const layers = generate(map, {
          family: id satisfies FamilyId,
          form: form.id,
          params: look.params,
          reading: look.reading,
          inks: threeInks('pitch'),
          seed: 3,
          range,
          box: { x: 0, y: 0, width: 1000, height: 1400 },
          unit: 1,
        });
        for (const layer of layers) {
          const sizes =
            layer.kind === 'dots' ? layer.radii : layer.kind === 'lines' ? layer.widths : [];
          for (const list of [layer.points, layer.times, sizes]) {
            for (let i = 0; i < list.length; i++) {
              if (!Number.isFinite(list[i])) throw new Error(`${id} ${form.id}, ${range.from}`);
            }
          }
        }
      }
    }
  });

  it('survives audio that ends before it said it would', () => {
    const none = new Extractor(1000, 2, RATE).finish();
    expect([broken(none), none.rms, none.peak]).toEqual([[], 0, 0]);
    const some = new Extractor(RATE, 1, RATE);
    some.push([pure(0.25, 440)]);
    const map = some.finish();
    expect(broken(map)).toEqual([]);
    expect(map.rms).toBeCloseTo(0.5 / Math.SQRT2, 3);
  });

  it('measures ten minutes, the longest there may be', () => {
    const minute = extract([hits(60, [], 'drum', 0.7, 8000)], 8000);
    const extractor = new Extractor(8000 * LIMITS.seconds, 1, 8000);
    const beat = hits(1, [0.1, 0.6], 'drum', 0.7, 8000);
    for (let second = 0; second < LIMITS.seconds; second++) extractor.push([beat]);
    const map = extractor.finish();
    expect(broken(map)).toEqual([]);
    expect(map.onsets).toHaveLength(LIMITS.seconds * 2);
    expect(map.tempo?.bpm).toBeCloseTo(120, 1);
    expect(map.spectrum).toHaveLength(minute.spectrum.length);
  });
});

/** Decoded audio as browsers hand it over. */
class Decoded {
  readonly #data: Float32Array[];
  readonly sampleRate: number;
  readonly length: number;
  constructor(data: Float32Array[], sampleRate: number, length = data[0]?.length ?? 0) {
    this.#data = data;
    this.sampleRate = sampleRate;
    this.length = length;
  }
  get numberOfChannels() {
    return this.#data.length;
  }
  get duration() {
    return this.length / this.sampleRate;
  }
  copyFromChannel(target: Float32Array, channel: number, start: number) {
    const data = this.#data[channel] as Float32Array;
    target.set(data.subarray(start, start + target.length));
  }
}

/** Node has no decoder, media element or worker. These stand in, around the real import and worker code. */
describe('importing', () => {
  const log = { rates: [] as number[], stopped: 0, chunks: 0 };
  let decode: (rate: number) => Promise<Decoded>;
  let probe: (audio: { duration: number; emit: (event: string) => void }) => void;
  let onChunk: () => void;

  beforeEach(async () => {
    Object.assign(log, { rates: [], stopped: 0, chunks: 0 });
    decode = async (rate) => new Decoded([pure(0.5, 440, 0.5, rate)], rate);
    probe = (audio) => {
      audio.duration = 0.5;
      audio.emit('loadedmetadata');
    };
    onChunk = () => {};

    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        readonly #rate: number;
        constructor(_channels: number, _length: number, rate: number) {
          this.#rate = rate;
        }
        decodeAudioData() {
          log.rates.push(this.#rate);
          return decode(this.#rate);
        }
      },
    );
    vi.stubGlobal('document', {
      createElement: () => {
        const events = new EventTarget();
        const audio = {
          duration: Number.NaN,
          currentTime: 0,
          preload: '',
          load() {},
          removeAttribute() {},
          addEventListener: events.addEventListener.bind(events),
          emit: (name: string) => events.dispatchEvent(new Event(name)),
          set src(_: string) {
            setTimeout(() => probe(audio));
          },
        };
        return audio;
      },
    });
    const scope = {
      onmessage: (_: { data: unknown }) => {},
      postMessage: (_: unknown) => {},
    };
    vi.stubGlobal('self', scope);
    vi.resetModules();
    await import('../src/audio/analysis.worker.ts');
    vi.stubGlobal(
      'Worker',
      class {
        onmessage: ((event: { data: unknown }) => void) | null = null;
        #running = true;
        postMessage(data: { type: string }) {
          setTimeout(() => {
            if (!this.#running) return;
            if (data.type === 'chunk') {
              log.chunks++;
              onChunk();
            }
            scope.postMessage = (reply) => this.onmessage?.({ data: reply });
            scope.onmessage({ data });
          });
        }
        terminate() {
          this.#running = false;
          log.stopped++;
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const file = (bytes: Uint8Array | string, name = 'sound.wav') =>
    new File([bytes as Uint8Array<ArrayBuffer>], name);
  const wav = (rate = RATE, frames = 100) => encodeWav([new Float32Array(frames)], rate);
  const load = (what: File, signal = new AbortController().signal) =>
    importAudio(what, { signal }).then(({ map }) => map);
  const reasonOf = (work: Promise<unknown>) =>
    work.then(
      () => 'no failure',
      (error: unknown) => (error instanceof AudioImportError ? error.reason : error),
    );

  it('measures what the decoder returns, whatever the file is called', async () => {
    const map = await load(file(wav(), 'really a wav.mp3'));
    expect(broken(map)).toEqual([]);
    expect(map.duration).toBe(0.5);
    expect(map.peak).toBeCloseTo(0.5, 3);
    expect(log.stopped).toBe(1);
  });

  it('decodes a WAV at its own rate, inside what browsers and the analysis can do', async () => {
    for (const rate of [3000, 8000, 22_050, 48_000, 192_000]) await load(file(wav(rate)));
    await load(file('anything else', 'song.mp3'));
    expect(log.rates).toEqual([8000, 8000, 22_050, 48_000, 48_000, 44_100]);
  });

  it('tells an empty file from one it cannot read', async () => {
    expect(await reasonOf(load(file('')))).toBe('empty');
    expect(await reasonOf(load(file(wav(RATE, 0))))).toBe('empty');
    expect(log.rates).toEqual([]);
    decode = async () => new Decoded([new Float32Array(0)], RATE);
    expect(await reasonOf(load(file(wav())))).toBe('empty');
    decode = async () => {
      throw new DOMException('Unable to decode audio data', 'EncodingError');
    };
    expect(await reasonOf(load(file(wav())))).toBe('unreadable');
    probe = (audio) => audio.emit('error');
    expect(await reasonOf(load(file('ID3 and nothing after it', 'tags.mp3')))).toBe('unreadable');
  });

  it('checks the limits before decoding, and again after it', async () => {
    probe = (audio) => {
      audio.duration = LIMITS.seconds + 1;
      audio.emit('loadedmetadata');
    };
    expect(await reasonOf(load(file('long', 'long.mp3')))).toBe('too-long');
    expect(log.rates).toEqual([]);
    decode = async () => new Decoded([silence(0)], RATE, RATE * (LIMITS.seconds + 1));
    expect(await reasonOf(load(file(wav())))).toBe('too-long');
    const wide = Array.from({ length: 6 }, () => silence(0));
    decode = async () => new Decoded(wide, RATE, RATE * 500);
    expect(await reasonOf(load(file(wav())))).toBe('too-heavy');
    expect(log.chunks).toBe(0);
  });

  it('takes the length of an MP3 from its frames, whatever the browser says', async () => {
    const frames = new Uint8Array(20 * 417);
    for (let i = 0; i < 20; i++) frames.set([0xff, 0xfb, 0x90, 0], i * 417);
    // Neither one that never answers nor one that is far off keeps it out.
    probe = () => {};
    expect((await load(file(frames, 'silent.mp3'))).duration).toBe(0.5);
    probe = (audio) => {
      audio.duration = LIMITS.seconds + 1;
      audio.emit('loadedmetadata');
    };
    expect((await load(file(frames, 'long.mp3'))).duration).toBe(0.5);
  });

  it('measures NaN and infinity from a decoder as silence', async () => {
    const bad = pure(0.5, 440).map((v, i) =>
      i % 3 ? v : i % 2 ? Number.NaN : Number.NEGATIVE_INFINITY,
    );
    decode = async () => new Decoded([bad], RATE);
    const map = await load(file(wav()));
    expect(broken(map)).toEqual([]);
    expect(map.peak).toBeCloseTo(0.5, 2);
    // A damaged file can hold any number that a float can, but some programs write whole numbers.
    bad[7] = 3e30;
    expect((await load(file(wav()))).peak).toBeCloseTo(0.5, 2);
    bad[7] = 30_000;
    expect((await load(file(wav()))).peak).toBeCloseTo(30_000, 0);
  });

  it('says how much of a file is missing', async () => {
    const whole = wav(RATE, RATE * 4);
    const import_ = (what: Uint8Array) =>
      importAudio(file(what), { signal: new AbortController().signal });
    expect((await import_(whole)).missing).toBeNull();
    expect((await import_(whole.subarray(0, 44 + RATE))).missing).toEqual({ read: 0.5, stated: 4 });
    decode = async () => {
      throw new DOMException('Unable to decode audio data', 'EncodingError');
    };
    expect(await reasonOf(load(file(whole.subarray(0, 44 + RATE))))).toBe('cut');
    expect(await reasonOf(load(file(whole)))).toBe('unreadable');
  });

  it('stops wherever it is cancelled, and can import again', async () => {
    const stages: Record<string, (cancel: () => void) => void> = {
      'before the start': (cancel) => cancel(),
      'while asking for the length': (cancel) => {
        probe = cancel;
      },
      'while decoding': (cancel) => {
        // Browsers cannot stop a decode, so it goes on for a while after the import was dropped.
        decode = (rate) => {
          cancel();
          return new Promise((resolve) => {
            finish = () => resolve(new Decoded([pure(0.5, 440)], rate));
          });
        };
      },
      'while measuring': (cancel) => {
        decode = async (rate) => new Decoded([white(20)], rate);
        onChunk = () => log.chunks === 2 && cancel();
      },
    };
    const [plainDecode, plainProbe] = [decode, probe];
    let finish = () => {};
    for (const [stage, arrange] of Object.entries(stages)) {
      Object.assign(log, { stopped: 0, chunks: 0 });
      const controller = new AbortController();
      arrange(() => controller.abort());
      const outcome = await reasonOf(load(file('sound', 'sound.mp3'), controller.signal));
      expect((outcome as DOMException).name, stage).toBe('AbortError');
      if (stage === 'while measuring') {
        expect(log.stopped).toBeGreaterThan(0);
        expect(log.chunks).toBe(2);
      } else expect(log.chunks, stage).toBe(0);
      finish();
      [decode, probe, onChunk] = [plainDecode, plainProbe, () => {}];
    }
    expect((await load(file('sound', 'sound.mp3'))).duration).toBe(0.5);
  });
});
