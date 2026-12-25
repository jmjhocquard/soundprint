/** Kilobits a second by the four bits of a frame header, for layer 3 and layer 2. */
const RATES = {
  first: [
    [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  ],
  // Versions 2 and 2.5 share one table for both layers.
  later: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
} as const;
const SAMPLE_RATES = [44_100, 48_000, 32_000] as const;

interface Frame {
  bytes: number;
  samples: number;
  sampleRate: number;
}

function frameAt(bytes: Uint8Array, at: number): Frame | null {
  if (at + 4 > bytes.length || bytes[at] !== 0xff) return null;
  const [second, third] = [bytes[at + 1] as number, bytes[at + 2] as number];
  if (second >> 5 !== 7) return null;
  // 3 is version 1, 2 is version 2, 0 is version 2.5.
  const version = (second >> 3) & 3;
  // 1 is layer 3, 2 is layer 2. Layer 1 is not found in files.
  const layer = (second >> 1) & 3;
  const base = SAMPLE_RATES[(third >> 2) & 3];
  if (version === 1 || (layer !== 1 && layer !== 2) || base === undefined) return null;
  const table = version === 3 ? RATES.first[layer - 1] : RATES.later;
  const rate = table?.[third >> 4];
  if (!rate) return null;
  const sampleRate = base / (version === 3 ? 1 : version === 2 ? 2 : 4);
  const samples = version !== 3 && layer === 1 ? 576 : 1152;
  const padding = (third >> 1) & 1;
  return {
    bytes: Math.floor((samples / 8) * ((rate * 1000) / sampleRate)) + padding,
    samples,
    sampleRate,
  };
}

/** Where the sound begins, after the names and pictures that stand in front of it. */
function afterTags(bytes: Uint8Array): number {
  let at = 0;
  while (bytes[at] === 0x49 && bytes[at + 1] === 0x44 && bytes[at + 2] === 0x33) {
    const size = [6, 7, 8, 9].reduce((sum, i) => sum * 128 + ((bytes[at + i] ?? 0) & 127), 0);
    const footer = ((bytes[at + 5] ?? 0) & 16) !== 0;
    at += 10 + size + (footer ? 10 : 0);
  }
  // Some programs leave room behind the tag.
  while (at < bytes.length && bytes[at] === 0) at++;
  return at;
}

/**
 * Length of an MP3 in seconds, counted frame by frame. The header at its start
 * can say anything: files that were joined give the length of the first one.
 * Null when it is not an MP3.
 */
export function mp3Seconds(file: ArrayBuffer): number | null {
  const bytes = new Uint8Array(file);
  let at = afterTags(bytes);
  const first = frameAt(bytes, at);
  if (!first || !frameAt(bytes, at + first.bytes)) return null;
  let seconds = 0;
  while (at < bytes.length) {
    const frame = frameAt(bytes, at);
    // What looks like a frame inside something else has no other one behind it.
    if (frame && (at + frame.bytes >= bytes.length || frameAt(bytes, at + frame.bytes))) {
      seconds += frame.samples / frame.sampleRate;
      at += frame.bytes;
    } else {
      at = bytes.indexOf(0xff, at + 1);
      if (at < 0) break;
    }
  }
  return seconds;
}
