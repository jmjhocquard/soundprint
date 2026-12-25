/** What has to be known about a JPEG to pass it on as it is, and to say how large it is meant to be. */

const word = (bytes: Uint8Array, at: number): number =>
  ((bytes[at] as number) << 8) | (bytes[at + 1] as number);

interface Segment {
  marker: number;
  /** Of what the segment holds, after its length. */
  from: number;
  to: number;
}

/** Everything before the pixels, or null when it is not a JPEG that holds together. */
function segmentsOf(bytes: Uint8Array): Segment[] | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const segments: Segment[] = [];
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1] as number;
    // Any number of these may fill up the room before a marker.
    if (marker === 0xff) {
      at++;
      continue;
    }
    const length = word(bytes, at + 2);
    const to = at + 2 + length;
    if (length < 2 || to > bytes.length) return null;
    segments.push({ marker, from: at + 4, to });
    // The pixels begin.
    if (marker === 0xda) return segments;
    at = to;
  }
  return null;
}

const PLAIN: ReadonlySet<number> = new Set([0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdb, 0xdd, 0xe0]);

/**
 * Whether a program that knows nothing but size and colour shows this file just
 * as a browser does. A turned photograph, a colour profile and the inks of a
 * printer all need more than that.
 */
export function isPlainJpeg(bytes: Uint8Array, width: number, height: number): boolean {
  const segments = segmentsOf(bytes);
  if (!segments) return false;
  // Only tables, the frame and the JFIF note. Others hold how the camera was held, a colour
  // profile, how colours were mixed, or words that nobody wants to pass on without knowing.
  if (!segments.every(({ marker }) => PLAIN.has(marker))) return false;
  // The file has to end where the picture does.
  if (word(bytes, bytes.length - 2) !== 0xffd9) return false;
  const frame = segments.find(({ marker }) => marker >= 0xc0 && marker <= 0xc2);
  if (!frame || frame.to - frame.from < 6) return false;
  const [depth, components] = [bytes[frame.from], bytes[frame.from + 5]];
  return (
    depth === 8 &&
    components === 3 &&
    word(bytes, frame.from + 1) === height &&
    word(bytes, frame.from + 3) === width
  );
}

/**
 * The same file without the profile that says what its colours mean. Only for files that a canvas
 * has just written: its colours are sRGB, which is what programs take for granted without one.
 */
export function withoutProfile(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const kept = [bytes.subarray(0, 2)];
  let end = 2;
  for (const { marker, from, to } of segmentsOf(bytes) ?? []) {
    if (marker !== 0xe2) kept.push(bytes.subarray(end, to));
    // Nothing but filling can stand between two parts.
    else kept.push(bytes.subarray(end, from - 4));
    end = to;
  }
  kept.push(bytes.subarray(end));
  const out = new Uint8Array(kept.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of kept) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const JFIF = [0x4a, 0x46, 0x49, 0x46, 0];

/** The same file, with a note of how many pixels go into an inch. */
export function withDensity(bytes: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  const value = Math.max(1, Math.min(65_535, Math.round(dpi)));
  const density = [1, value >> 8, value & 0xff, value >> 8, value & 0xff];
  const head = segmentsOf(bytes)?.[0];
  if (head?.marker === 0xe0 && JFIF.every((byte, i) => bytes[head.from + i] === byte)) {
    const out = Uint8Array.from(bytes);
    out.set(density, head.from + 7);
    return out;
  }
  const note = [0xff, 0xe0, 0, 16, ...JFIF, 1, 1, ...density, 0, 0];
  const out = new Uint8Array(bytes.length + note.length);
  out.set(bytes.subarray(0, 2));
  out.set(note, 2);
  out.set(bytes.subarray(2), 2 + note.length);
  return out;
}
