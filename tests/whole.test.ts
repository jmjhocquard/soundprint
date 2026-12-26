import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wavOfAiff } from '../src/audio/aiff.ts';
import { encodeWav, readWavInfo } from '../src/audio/wav.ts';
import { mendedFlac, missingOf, statedBy } from '../src/audio/whole.ts';
import { missingMessage } from '../src/studio/messages.ts';

/** Four seconds, or as long as said, written by ffmpeg. */
const read = (name: string): ArrayBuffer => {
  const bytes = readFileSync(new URL(`../e2e/fixtures/${name}`, import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer;
};
const cut = (file: ArrayBuffer, share = 0.6) => file.slice(0, Math.floor(file.byteLength * share));

describe('whether a file is all there', () => {
  it.each([
    ...(['tone.flac', 'tone.opus', 'tone.ogg', 'tone.m4a', 'tone.webm', 'xing.mp3'] as const),
  ])('finds nothing wrong with %s, and sees that it was cut', (name) => {
    const file = read(name);
    expect(missingOf(statedBy(file), 4)).toBeNull();
    for (const share of [0.3, 0.6, 0.95]) {
      expect(missingOf(statedBy(cut(file, share)), 4 * share - 0.1), `${share}`).not.toBeNull();
    }
  });

  it('knows how long it should have been, where the file says so', () => {
    for (const name of ['tone.flac', 'xing.mp3']) {
      const stated = missingOf(statedBy(cut(read(name))), 2.4)?.stated;
      expect(stated, name).toBeGreaterThan(3.95);
      expect(stated, name).toBeLessThan(4.12);
    }
    const wav = encodeWav([new Float32Array(8000 * 4)], 8000);
    expect(statedBy(wav)).toEqual({ seconds: null, cut: false });
    expect(statedBy(cut(wav))).toEqual({ seconds: 4, cut: true });
    expect(statedBy(cut(read('tone.aiff')))).toEqual({ seconds: 1, cut: true });
  });

  it('mends a FLAC up to its last whole frame', () => {
    const file = read('tone.flac');
    expect(statedBy(file)).toEqual({ seconds: 4, cut: false });
    expect(mendedFlac(file)).toBeNull();
    for (const share of [0.2, 0.5, 0.61, 0.9]) {
      const torn = cut(file, share);
      const mended = mendedFlac(torn) as ArrayBuffer;
      expect(mended.byteLength).toBeLessThan(torn.byteLength);
      const stated = statedBy(mended);
      expect(stated?.cut).toBe(false);
      // Loud and soft parts pack differently, so this is about right.
      expect(Math.abs((stated?.seconds as number) - 4 * share)).toBeLessThan(0.4);
    }
    // Nothing whole is left of so little.
    expect(mendedFlac(cut(file, 0.001))).toBeNull();
    for (const other of ['tone.ogg', 'xing.mp3', 'tone.aiff']) {
      expect(mendedFlac(cut(read(other)))).toBeNull();
    }
  });

  it('does not take a size that a recorder left open for a cut', () => {
    for (const size of [0, 0x7fffffff, 0xffffffff]) {
      const wav = encodeWav([new Float32Array(8000)], 8000);
      new DataView(wav).setUint32(40, size, true);
      expect(statedBy(wav)).toBeNull();
    }
    expect(missingOf(statedBy(read('live.webm')), 2)).toBeNull();
    expect(missingOf(statedBy(read('tone.mp3')), 2)).toBeNull();
  });

  it('survives anything', () => {
    for (const name of [
      'tone.flac',
      'tone.opus',
      'tone.m4a',
      'tone.webm',
      'xing.mp3',
      'tone.aiff',
    ]) {
      const file = read(name);
      for (let length = 0; length < 200; length++) {
        expect(() => statedBy(file.slice(0, length))).not.toThrow();
        expect(() => wavOfAiff(file.slice(0, length))).not.toThrow();
      }
      const noisy = new Uint8Array(file.slice(0, 4000));
      for (let i = 0; i < 300; i++) {
        noisy[(i * 37) % 120] = (i * 101) % 256;
        expect(() => statedBy(noisy.buffer)).not.toThrow();
        expect(() => wavOfAiff(noisy.buffer)).not.toThrow();
      }
    }
  });

  it('says it in words', () => {
    expect(missingMessage('a.flac', { read: 72, stated: 200 })).toBe(
      'a.flac is not complete. It should last 3:20, and 1:12 of it could be read.',
    );
    expect(missingMessage('a.ogg', { read: 72, stated: null })).toContain('the 1:12 that');
    expect(missingMessage('a.wav', { read: 72.1, stated: 72.4 })).toBe(
      'The very end of a.wav is missing.',
    );
  });
});

describe('an AIFF', () => {
  const tone = (t: number) =>
    (0.4 * Math.sin(2 * Math.PI * 330 * t) * (1 + Math.sin(2 * Math.PI * 3 * t))) / 2 +
    0.05 * Math.sin(2 * Math.PI * 2600 * t);

  it.each([
    ['tone.aiff', 1, 24],
    ['sowt.aifc', 0.3, 16],
    ['float.aifc', 0.3, 32],
  ] as const)('gives the same samples as a WAV: %s', (name, seconds, bits) => {
    const wav = wavOfAiff(read(name)) as ArrayBuffer;
    const info = readWavInfo(wav);
    expect(info).toMatchObject({ sampleRate: 22_050, channels: 1 });
    expect(info?.duration).toBeCloseTo(seconds, 3);
    const view = new DataView(wav, 44);
    const at = {
      16: (i: number) => view.getInt16(i * 2, true) / 32_768,
      24: (i: number) => (view.getInt32(i * 3 - 1, true) >> 8) / 8_388_608,
      32: (i: number) => view.getFloat32(i * 4, true),
    }[bits];
    for (let i = 1; i < 6000; i += 7) expect(at(i)).toBeCloseTo(tone(i / 22_050), 3);
  });

  it('is left alone when it is packed, or is something else', () => {
    const packed = new Uint8Array(read('sowt.aifc'));
    packed.set(new TextEncoder().encode('ima4'), 0x32);
    expect(wavOfAiff(packed.buffer)).toBeNull();
    expect(wavOfAiff(read('tone.flac'))).toBeNull();
  });
});
