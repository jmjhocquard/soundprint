import { expect, it } from 'vitest';
import { readChannelCount } from '../src/audio/channels.ts';

/** A few bytes of container, the codec's signature, then its header fields. */
function header(signature: string, fields: number[]): ArrayBuffer {
  const lead = Array.from({ length: 40 }, (_, i) => i);
  const text = Array.from(signature, (char) => char.charCodeAt(0));
  return Uint8Array.from([...lead, ...text, ...fields]).buffer;
}

it('reads the count from Opus, Vorbis and FLAC headers', () => {
  expect(readChannelCount(header('OpusHead', [1, 8]))).toBe(8);
  expect(readChannelCount(header('\u0001vorbis', [0, 0, 0, 0, 6]))).toBe(6);
  // STREAMINFO: 4 bytes of block header, 10 of sizes, then 20 bits of rate and 3 of channels.
  const streamInfo = [0, 0, 0, 34, ...Array(10).fill(0), 0x0a, 0xc4, 0x42];
  expect(readChannelCount(header('fLaC', streamInfo))).toBe(2);
});

it('returns null for other files and for headers that stop short', () => {
  expect(readChannelCount(new ArrayBuffer(0))).toBeNull();
  expect(readChannelCount(new Uint8Array(500).buffer)).toBeNull();
  expect(readChannelCount(header('OpusHead', []))).toBeNull();
  expect(readChannelCount(header('OpusHead', [1, 0]))).toBeNull();
  expect(readChannelCount(header('fLaC', [0, 0]))).toBeNull();
});
