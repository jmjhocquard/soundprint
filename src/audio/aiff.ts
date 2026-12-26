import { extended } from './whole.ts';

/** How the samples of an AIFF lie: whole numbers or floating point, and which byte comes first. */
const KINDS: Record<string, { float: boolean; little: boolean }> = {
  NONE: { float: false, little: false },
  twos: { float: false, little: false },
  sowt: { float: false, little: true },
  in24: { float: false, little: false },
  in32: { float: false, little: false },
  fl32: { float: true, little: false },
  FL32: { float: true, little: false },
  fl64: { float: true, little: false },
  FL64: { float: true, little: false },
};

/**
 * The same samples as a WAV, which every browser can read and play. Studios on
 * a Mac hand over AIFF, and only Safari knows it. Null when it is no AIFF, or
 * one that is packed.
 */
export function wavOfAiff(file: ArrayBuffer): ArrayBuffer | null {
  const view = new DataView(file);
  const tag = (at: number) =>
    String.fromCharCode(
      ...[0, 1, 2, 3].map((i) => (at + i < file.byteLength ? view.getUint8(at + i) : 0)),
    );
  if (file.byteLength < 12 || tag(0) !== 'FORM' || !['AIFF', 'AIFC'].includes(tag(8))) return null;
  let format: { channels: number; bytes: number; rate: number; kind: string } | null = null;
  /** The samples can stand before what says how to read them. */
  let samples: { from: number; end: number } | null = null;
  for (let at = 12; at + 8 <= file.byteLength; ) {
    const size = view.getUint32(at + 4);
    const body = at + 8;
    if (tag(at) === 'COMM' && body + 18 <= file.byteLength) {
      format = {
        channels: view.getUint16(body),
        bytes: Math.ceil(view.getUint16(body + 6) / 8),
        rate: Math.round(extended(view, body + 8)),
        kind: tag(8) === 'AIFC' ? tag(body + 18) : 'NONE',
      };
    }
    if (tag(at) === 'SSND' && body + 8 <= file.byteLength) {
      const end = Math.min(body + size, file.byteLength);
      samples = { from: Math.min(body + 8 + view.getUint32(body), end), end };
    }
    if (format && samples) break;
    at = body + size + (size % 2);
  }
  const kind = format && KINDS[format.kind];
  if (!samples || !format || !kind || format.channels === 0 || !(format.rate > 0)) return null;
  if (kind.float ? ![4, 8].includes(format.bytes) : format.bytes < 1 || format.bytes > 4) {
    return null;
  }
  return written(new Uint8Array(file, 0, samples.end), samples.from, format, kind);
}

function written(
  source: Uint8Array,
  from: number,
  { channels, bytes, rate }: { channels: number; bytes: number; rate: number },
  { float, little }: { float: boolean; little: boolean },
): ArrayBuffer {
  const samples = Math.floor((source.length - from) / bytes / channels) * channels;
  // Doubles are halved, because not every browser takes them.
  const wide = float ? 4 : bytes;
  const buffer = new ArrayBuffer(44 + samples * wide);
  const [view, target] = [new DataView(buffer), new Uint8Array(buffer)];
  const put = (at: number, words: string) => {
    for (let i = 0; i < words.length; i++) target[at + i] = words.charCodeAt(i);
  };
  put(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  put(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, float ? 3 : 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * wide, true);
  view.setUint16(32, channels * wide, true);
  view.setUint16(34, wide * 8, true);
  put(36, 'data');
  view.setUint32(40, samples * wide, true);
  if (float) {
    const read = new DataView(source.buffer, from);
    for (let i = 0; i < samples; i++) {
      const at = i * bytes;
      const value = bytes === 8 ? read.getFloat64(at, little) : read.getFloat32(at, little);
      view.setFloat32(44 + i * 4, value, true);
    }
    return buffer;
  }
  for (let i = 0; i < samples; i++) {
    for (let b = 0; b < bytes; b++) {
      const byte = source[from + i * bytes + (little ? b : bytes - 1 - b)] as number;
      // In a WAV, samples of one byte have no sign.
      target[44 + i * bytes + b] = bytes === 1 ? byte ^ 0x80 : byte;
    }
  }
  return buffer;
}
