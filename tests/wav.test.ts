import { describe, expect, it } from 'vitest';
import { readWavInfo } from '../src/audio/wav.ts';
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
