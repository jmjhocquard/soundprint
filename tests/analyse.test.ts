import { describe, expect, it } from 'vitest';
import { analyse, BASE_BINS, EmptyAudioError, envelope, toDecibels } from '../src/audio/analyse.ts';
import { AudioImportError, measure } from '../src/audio/import.ts';
import { LAYOUTS, SHAPES, sliceCount } from '../src/poster/options.ts';
import { sine } from './support/wav.ts';

const RATE = 48_000;

describe('analyse', () => {
  it('measures a sine: peak is its level, RMS is level over root two', () => {
    const result = analyse([sine(1, RATE, 1000, 0.5)], RATE);
    expect(result.peak).toBeCloseTo(0.5, 5);
    expect(result.rms).toBeCloseTo(0.5 / Math.SQRT2, 5);
    expect(result.duration).toBe(1);
    const { peak, rms } = envelope(result, 48);
    for (const value of peak) expect(value).toBeCloseTo(0.5, 3);
    for (const value of rms) expect(value).toBeCloseTo(0.5 / Math.SQRT2, 2);
  });

  it('measures silence as zero, which is minus infinity dBFS', () => {
    const result = analyse([new Float32Array(RATE)], RATE);
    expect(result.peak).toBe(0);
    expect(result.rms).toBe(0);
    expect(toDecibels(result.peak)).toBe(Number.NEGATIVE_INFINITY);
    expect(envelope(result, 96).peak.every((value) => value === 0)).toBe(true);
  });

  it('puts an impulse in exactly one bin, whatever its sign', () => {
    const data = new Float32Array(RATE);
    data[24_600] = -1;
    const result = analyse([data], RATE);
    const { peak, rms } = envelope(result, 96);
    const hits = Array.from(peak.entries()).filter(([, value]) => value > 0);
    expect(hits).toEqual([[Math.floor((24_600 / RATE) * 96), 1]]);
    expect(rms[49]).toBeCloseTo(Math.sqrt(1 / 500), 10);
    expect(result.rms).toBeCloseTo(Math.sqrt(1 / RATE), 12);
  });

  it('does not cancel opposite phases', () => {
    const left = sine(1, RATE, 440, 0.8);
    const right = left.map((value) => -value);
    const stereo = analyse([left, right], RATE);
    const mono = analyse([left], RATE);
    expect(stereo.peak).toBe(mono.peak);
    expect(stereo.rms).toBeCloseTo(mono.rms, 12);
  });

  it('takes peak from the louder channel and averages energy over both', () => {
    const left = new Float32Array(RATE).fill(0.6);
    const result = analyse([left, new Float32Array(RATE)], RATE);
    expect(result.peak).toBeCloseTo(0.6, 6);
    expect(result.rms).toBeCloseTo(0.6 / Math.SQRT2, 6);
  });

  it.each([1, 7, 500, BASE_BINS - 1, BASE_BINS + 1])('leaves no holes in a %i frame clip', (n) => {
    const data = new Float32Array(n).fill(0.25);
    const result = analyse([data], RATE);
    expect(result.rms).toBeCloseTo(0.25, 12);
    expect(envelope(result, 1152).peak.every((value) => value === 0.25)).toBe(true);
  });

  it('keeps the exact file RMS for a short impulse', () => {
    const data = new Float32Array(100);
    data[30] = 1;
    expect(analyse([data], RATE).rms).toBeCloseTo(0.1, 12);
  });

  it('reads NaN and infinity as silence', () => {
    const result = analyse([Float32Array.of(Number.NaN, 0.5, Number.POSITIVE_INFINITY, 0)], RATE);
    expect(result.peak).toBe(0.5);
    expect(result.rms).toBeCloseTo(0.25, 12);
  });

  it('keeps the file peak at every detail', () => {
    const result = analyse([sine(0.37, RATE, 333, 0.9)], RATE);
    for (const { id: layout } of LAYOUTS) {
      for (const { id: shape } of SHAPES) {
        for (let detail = 0; detail <= 4; detail++) {
          const bins = sliceCount({ title: '', palette: 'acid', layout, shape, detail });
          expect(BASE_BINS % bins, `${layout} ${shape} ${detail}`).toBe(0);
          const { peak, rms } = envelope(result, bins);
          expect(Math.max(...peak)).toBe(result.peak);
          rms.forEach((value, i) => {
            expect(value).toBeLessThanOrEqual((peak[i] ?? 0) + 1e-12);
          });
        }
      }
    }
  });

  it('gives the same result every time', () => {
    const data = sine(0.5, RATE, 220);
    expect(analyse([data], RATE)).toEqual(analyse([data], RATE));
  });

  it('refuses empty audio, bad rates and uneven bin counts', () => {
    expect(() => analyse([], RATE)).toThrow(EmptyAudioError);
    expect(() => analyse([new Float32Array(0)], RATE)).toThrow(EmptyAudioError);
    expect(() => analyse([new Float32Array(1)], 0)).toThrow(RangeError);
    expect(() => envelope(analyse([new Float32Array(1)], RATE), 7)).toThrow(RangeError);
  });
});

describe('measure', () => {
  it('matches the synchronous analysis', async () => {
    const data = sine(1, RATE, 100);
    const { signal } = new AbortController();
    expect(await measure([data], RATE, { signal })).toEqual(analyse([data], RATE));
  });

  it('stops when it is cancelled', async () => {
    const controller = new AbortController();
    const long = new Float32Array(RATE * 120);
    const work = measure([long, long], RATE, {
      signal: controller.signal,
      onProgress: () => controller.abort(),
    });
    await expect(work).rejects.toThrow(/abort/i);
  });

  it('reports audio without samples as empty', async () => {
    const { signal } = new AbortController();
    const work = measure([], RATE, { signal });
    await expect(work).rejects.toBeInstanceOf(AudioImportError);
    await expect(work).rejects.toMatchObject({ reason: 'empty' });
  });
});
