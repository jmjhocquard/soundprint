import { describe, expect, it } from 'vitest';
import { encodeWav as encodeForPlayback, readWavInfo } from '../src/audio/wav.ts';
import { encodeWav, sine } from './support/wav.ts';

const wav = () => {
  const tone = sine(0.5, 22_050, 440);
  return encodeWav([tone, tone], 22_050);
};
const bufferOf = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer;

describe('readWavInfo', () => {
  it('reads rate, channels and duration', () => {
    expect(readWavInfo(bufferOf(wav()))).toEqual({
      sampleRate: 22_050,
      channels: 2,
      duration: 0.5,
    });
  });

  it('skips chunks it does not know, including odd sized ones', () => {
    const source = wav();
    const extra = new Uint8Array([0x4c, 0x49, 0x53, 0x54, 3, 0, 0, 0, 1, 2, 3, 0]);
    const bytes = new Uint8Array(source.length + extra.length);
    bytes.set(source.subarray(0, 12));
    bytes.set(extra, 12);
    bytes.set(source.subarray(12), 12 + extra.length);
    expect(readWavInfo(bufferOf(bytes))?.duration).toBe(0.5);
  });

  it('trusts the bytes in the file over a data size that is too large', () => {
    const bytes = wav();
    new DataView(bytes.buffer).setUint32(40, 0xffffffff, true);
    expect(readWavInfo(bufferOf(bytes))?.duration).toBe(0.5);
  });

  it('reads to the end when a recorder left the data size at zero', () => {
    const bytes = wav();
    new DataView(bytes.buffer).setUint32(40, 0, true);
    expect(readWavInfo(bufferOf(bytes))?.duration).toBe(0.5);
  });

  it('works out the frame size instead of trusting the stated one', () => {
    const bytes = wav();
    new DataView(bytes.buffer).setUint16(32, 4000, true);
    expect(readWavInfo(bufferOf(bytes))?.duration).toBe(0.5);
  });

  it('leaves packed codecs to the browser', () => {
    const bytes = wav();
    new DataView(bytes.buffer).setUint16(20, 0x11, true);
    expect(readWavInfo(bufferOf(bytes))).toBeNull();
  });

  it.each([
    ['nothing', new Uint8Array(0)],
    ['noise', new Uint8Array(64).fill(7)],
    ['only the header', wav().subarray(0, 20)],
    ['no data chunk', wav().subarray(0, 36)],
  ])('returns null for %s', (_, bytes) => {
    expect(readWavInfo(bufferOf(bytes))).toBeNull();
  });

  it('returns null when the format chunk is zeroed', () => {
    const bytes = wav();
    bytes.fill(0, 20, 36);
    expect(readWavInfo(bufferOf(bytes))).toBeNull();
  });
});

it('writes the built-in pieces as WAV that reads back the same', () => {
  const [left, right] = [sine(0.25, 32_000, 300, 0.9), sine(0.25, 32_000, 500, 1.4)];
  const bytes = encodeForPlayback([left, right], 32_000);
  expect(readWavInfo(bytes)).toEqual({ sampleRate: 32_000, channels: 2, duration: 0.25 });
  const samples = new Int16Array(bytes, 44);
  for (let i = 0; i < left.length; i += 97) {
    expect((samples[i * 2] as number) / 32_767).toBeCloseTo(left[i] as number, 3);
    // Past full scale is clipped, not wrapped round.
    const clipped = Math.max(-1, Math.min(1, right[i] as number));
    expect((samples[i * 2 + 1] as number) / 32_767).toBeCloseTo(clipped, 3);
  }
});
