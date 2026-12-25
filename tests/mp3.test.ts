import { describe, expect, it } from 'vitest';
import { mp3Seconds } from '../src/audio/mp3.ts';

/** Silent frames of version 1, layer 3, 128 kbit/s at 44.1 kHz: 417 bytes, 1152 samples. */
const frames = (count: number, head = [0xff, 0xfb, 0x90, 0], size = 417) => {
  const out = new Uint8Array(count * size);
  for (let i = 0; i < count; i++) out.set(head, i * size);
  return out;
};
const file = (...parts: readonly (Uint8Array | readonly number[])[]) =>
  Uint8Array.from(parts.flatMap((part) => [...part])).buffer;
const tag = (size: number) => [
  ...[0x49, 0x44, 0x33, 4, 0, 0, 0, 0, size >> 7, size & 127],
  ...new Array<number>(size).fill(0xff),
];
const ONE = 1152 / 44_100;

describe('the length of an MP3', () => {
  it('is counted, whatever stands around the frames', () => {
    expect(mp3Seconds(file(frames(100)))).toBeCloseTo(100 * ONE, 9);
    expect(mp3Seconds(file(tag(300), frames(100)))).toBeCloseTo(100 * ONE, 9);
    const names = [0x54, 0x41, 0x47, ...new Array<number>(125).fill(32)];
    expect(mp3Seconds(file(frames(100), names))).toBeCloseTo(99 * ONE, 1);
  });

  it('is that of every part of files that were joined', () => {
    const joined = file(tag(50), frames(40), tag(200), frames(60));
    expect(mp3Seconds(joined)).toBeCloseTo(100 * ONE, 1);
  });

  it('knows the slower versions, and layer 2', () => {
    // Version 2, 64 kbit/s at 22.05 kHz: 208 bytes, 576 samples.
    const second = frames(50, [0xff, 0xf3, 0x80, 0], 208);
    expect(mp3Seconds(file(second))).toBeCloseTo((50 * 576) / 22_050, 9);
    // Version 2.5, 8 kbit/s at 8 kHz: 72 bytes, 576 samples.
    const slowest = frames(50, [0xff, 0xe3, 0x18, 0], 72);
    expect(mp3Seconds(file(slowest))).toBeCloseTo((50 * 576) / 8000, 9);
    // Version 1, layer 2, 192 kbit/s at 48 kHz: 576 bytes, 1152 samples.
    const older = frames(50, [0xff, 0xfd, 0xa4, 0], 576);
    expect(mp3Seconds(file(older))).toBeCloseTo((50 * 1152) / 48_000, 9);
  });

  it('is unknown for anything else', () => {
    expect(mp3Seconds(new ArrayBuffer(0))).toBeNull();
    expect(mp3Seconds(file([0xff, 0xfb]))).toBeNull();
    expect(mp3Seconds(file(new Uint8Array(5000).fill(0xff)))).toBeNull();
    // AAC has the same first bits, with a layer that MP3 does not have.
    expect(mp3Seconds(file(frames(20, [0xff, 0xf1, 0x50, 0x80])))).toBeNull();
    expect(mp3Seconds(file(tag(127)))).toBeNull();
  });
});
