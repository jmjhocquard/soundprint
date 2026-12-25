import { describe, expect, it } from 'vitest';
import { extract } from '../src/audio/extract.ts';
import { contrast } from '../src/doc/colour.ts';
import { fieldsOf } from '../src/doc/fields.ts';
import { formatDecibels, formatDuration } from '../src/doc/figures.ts';
import { demoMap, silentMap } from './support/sounds.ts';
import { sine } from './support/wav.ts';

type Rest = Parameters<typeof fieldsOf> extends [unknown, ...infer R] ? R : never;
const values = (...rest: Rest) => fieldsOf({}, ...rest);

describe('the printed measurements', () => {
  it('are those of the sound', () => {
    const whole = values(demoMap('ballast'), { from: 0, to: 1 }, 'take.wav');
    expect(whole).toMatchObject({
      ...{ file: 'take.wav', length: '0:46', channels: 'Stereo' },
      ...{ peak: '\u22121.0 dBFS', rms: '\u221215.3 dBFS' },
    });
    expect(whole.attacks).toBe(String(demoMap('ballast').onsets.length));
    expect(values(silentMap(), { from: 0, to: 1 })).toMatchObject({
      ...{ length: '0:01', channels: 'Mono', attacks: '0', pulse: '' },
      ...{ peak: '\u2212inf dBFS', rms: '\u2212inf dBFS' },
    });
    expect(values(null, { from: 0, to: 1 })).toMatchObject({ length: '', peak: '', attacks: '' });
  });

  it('count only what lies in the passage', () => {
    const part = values(demoMap('ballast'), { from: 0, to: 0.5 });
    expect(part.length).toBe('0:00\u20130:23');
    expect(Number(part.attacks)).toBeLessThan(demoMap('ballast').onsets.length);
  });

  it('take levels inside the passage only', () => {
    const quiet = sine(2, 44_100, 440, 0.01);
    const loud = sine(2, 44_100, 440, 0.9);
    const map = extract([Float32Array.from([...quiet, ...loud])], 44_100);
    expect(values(map, { from: 0, to: 0.45 })).toMatchObject({
      ...{ peak: '\u221240.0 dBFS', rms: '\u221243.0 dBFS' },
    });
    expect(values(map, { from: 0.55, to: 1 })).toMatchObject({
      ...{ peak: '\u22120.9 dBFS', rms: '\u22123.9 dBFS' },
    });
  });

  it('never have a negative zero', () => {
    const full = extract([Float32Array.of(0.99999, -0.99999)], 44_100);
    expect(values(full, { from: 0, to: 1 }).peak).toBe('0.0 dBFS');
    expect(formatDecibels(-0.04)).toBe('0.0');
  });

  it('give durations as a clock does, and very short ones in seconds', () => {
    expect(formatDuration(59.6)).toBe('1:00');
    expect(formatDuration(600)).toBe('10:00');
    expect(formatDuration(0.1)).toBe('0.100 s');
  });
});

it('knows black on white from grey on grey', () => {
  expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 6);
  expect(contrast('#777777', '#777777')).toBe(1);
});
