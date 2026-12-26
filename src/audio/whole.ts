/**
 * Whether a file is all there, from what it says about itself. Browsers decode
 * as much as they can of a file that was cut off and mention nothing.
 */

export interface Stated {
  /** How long the file says it lasts. Null when it does not say. */
  seconds: number | null;
  /** It ends before it should. */
  cut: boolean;
}

/** What is not there of a sound that was read. */
export interface Missing {
  read: number;
  stated: number | null;
}

/** Decoders leave out their own delay, and add up to a frame. Less than this is not worth a word. */
const TOLERANCE = 0.25;
/** Recorders that stream write a size like this one, because they do not know it yet. */
const UNKNOWN_SIZE = 0x3fffffff;

export function missingOf(stated: Stated | null, read: number): Missing | null {
  if (!stated) return null;
  const { seconds, cut } = stated;
  if (seconds !== null) return read < seconds - TOLERANCE ? { read, stated: seconds } : null;
  return cut ? { read, stated: null } : null;
}

/** Null for a file of a kind that says nothing about its own length. */
export function statedBy(file: ArrayBuffer): Stated | null {
  const at = pastTag(new DataView(file));
  const view = new DataView(file, at);
  if (view.byteLength < 16) return null;
  const start = text(view, 0, 4);
  try {
    if (start === 'RIFF' && text(view, 8, 4) === 'WAVE') return wave(view);
    if (start === 'FORM') return aiff(view);
    if (start === 'fLaC') return flac(view);
    if (start === 'OggS') return ogg(view);
    if (text(view, 4, 4) === 'ftyp') return mp4(view);
    if (view.getUint32(0) === 0x1a45dfa3) return webm(view);
    return mp3(view);
  } catch (error) {
    // Reading past the end, which only a damaged header asks for. What can be decoded decides.
    if (error instanceof RangeError) return null;
    throw error;
  }
}

function text(view: DataView, at: number, length: number): string {
  let found = '';
  for (let i = at; i < at + length && i < view.byteLength; i++) {
    found += String.fromCharCode(view.getUint8(i));
  }
  return found;
}

/** Where the file itself begins. Some programs put an ID3 tag in front of anything. */
function pastTag(view: DataView): number {
  if (view.byteLength < 10 || text(view, 0, 3) !== 'ID3') return 0;
  const size = [6, 7, 8, 9].reduce((sum, i) => sum * 128 + (view.getUint8(i) & 127), 0);
  const next = 10 + size + (view.getUint8(5) & 16 ? 10 : 0);
  return next < view.byteLength ? next : 0;
}

function wave(view: DataView): Stated | null {
  let bytesPerSecond = 0;
  for (let at = 12; at + 8 <= view.byteLength; ) {
    const size = view.getUint32(at + 4, true);
    if (text(view, at, 4) === 'fmt ') bytesPerSecond = view.getUint32(at + 16, true);
    if (text(view, at, 4) === 'data') {
      if (size === 0 || size > UNKNOWN_SIZE || !bytesPerSecond) return null;
      const cut = at + 8 + size > view.byteLength;
      return { seconds: cut ? size / bytesPerSecond : null, cut };
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

function aiff(view: DataView): Stated | null {
  let seconds: number | null = null;
  for (let at = 12; at + 8 <= view.byteLength; ) {
    const size = view.getUint32(at + 4);
    if (text(view, at, 4) === 'COMM') {
      seconds = view.getUint32(at + 10) / extended(view, at + 16);
    }
    if (text(view, at, 4) === 'SSND') {
      const cut = at + 8 + size > view.byteLength;
      return { seconds: cut ? seconds : null, cut };
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

/** The number of 80 bits that AIFF gives its sample rate in. */
export function extended(view: DataView, at: number): number {
  const exponent = (view.getUint16(at) & 0x7fff) - 16_383;
  return (view.getUint32(at + 2) + view.getUint32(at + 6) / 2 ** 32) * 2 ** (exponent - 31);
}

function flac(view: DataView): Stated | null {
  // The first block always describes the stream: 20 bits of rate, then 3, 5 and 36 bits of length.
  if ((view.getUint8(4) & 127) !== 0) return null;
  const rate = view.getUint32(18) >>> 12;
  const samples = (view.getUint8(21) & 15) * 2 ** 32 + view.getUint32(22);
  if (samples === 0 || rate === 0) return null;
  const last = lastFrame(view);
  // The last one there begins a block before the end, or closer to it.
  const cut = last !== null && last.first + view.getUint16(10) < samples;
  return { seconds: samples / rate, cut };
}

/** How far from the end the last frame can begin. Larger ones are allowed, but nobody makes them. */
const FARTHEST = 1 << 19;
/** Bytes that are looked at in all. Only a file made to waste time asks for more. */
const MOST_EFFORT = 1 << 22;
/** What a frame can say about its rate and its samples, in the place of the head of the file. */
const RATES = [
  ...[0, 88_200, 176_400, 192_000, 8000, 16_000, 22_050, 24_000, 32_000, 44_100, 48_000, 96_000],
];
const DEPTHS = [0, 8, 12, -1, 16, 20, 24, 32];

/**
 * Which sample a frame begins with, if one begins here. Sound that is packed
 * holds every pattern sooner or later, so all of what is said has to fit.
 */
function frameAt(view: DataView, at: number): number | null {
  if (view.getUint8(at) !== 0xff || view.getUint8(at + 1) >> 1 !== 0x7c) return null;
  const [block, rate] = [view.getUint8(at + 2) >> 4, view.getUint8(at + 2) & 15];
  const [sides, depth] = [view.getUint8(at + 3) >> 4, (view.getUint8(at + 3) >> 1) & 7];
  if (block === 0 || rate === 15 || sides > 10 || view.getUint8(at + 3) & 1) return null;
  // The head of the file: 20 bits of rate, 3 of channels and 5 of depth, both less one.
  const head = view.getUint32(18);
  if (rate > 0 && rate < 12 && RATES[rate] !== head >>> 12) return null;
  if ((sides < 8 ? sides : 1) !== ((head >>> 9) & 7)) return null;
  if (depth > 0 && DEPTHS[depth] !== ((head >>> 4) & 31) + 1) return null;
  // A number of one to seven bytes, written as in UTF-8.
  const lead = view.getUint8(at + 4);
  const ones = Math.clz32(~(lead << 24));
  if (ones === 1 || ones > 7) return null;
  const length = ones || 1;
  const more = (block === 6 ? 1 : block === 7 ? 2 : 0) + (rate === 12 ? 1 : rate > 12 ? 2 : 0);
  const check = at + 4 + length + more;
  if (check >= view.byteLength) return null;
  let number = ones ? lead & (0x7f >> ones) : lead;
  for (let i = 1; i < length; i++) {
    const next = view.getUint8(at + 4 + i);
    if (next >> 6 !== 2) return null;
    number = number * 64 + (next & 63);
  }
  if (crc8(view, at, check) !== view.getUint8(check)) return null;
  // Frames of one size are counted. Those of many sizes say their first sample.
  const counted = (view.getUint8(at + 1) & 1) === 0;
  return counted ? number * view.getUint16(8) : number;
}

/** Where the last frame of a FLAC begins, and which sample it begins with. */
function lastFrame(view: DataView): { at: number; first: number } | null {
  let start = 4;
  for (let last = false; !last; ) {
    const block = view.getUint32(start);
    last = block >>> 31 === 1;
    start += 4 + (block & 0xffffff);
  }
  const end = Math.max(start, view.byteLength - FARTHEST);
  const effort = { left: MOST_EFFORT };
  for (let at = view.byteLength - 6; at >= end && effort.left > 0; at--) {
    const first = frameAt(view, at);
    // Only where another frame ends, whose checksum says so, does this one begin.
    if (first !== null && (at === start || endsFrame(view, start, at, effort))) {
      return { at, first };
    }
  }
  return null;
}

function endsFrame(view: DataView, start: number, end: number, effort: { left: number }): boolean {
  if (end - 2 < start) return false;
  const sum = view.getUint16(end - 2);
  const furthest = Math.max(start, end - FARTHEST);
  for (let at = end - 8; at >= furthest && effort.left > 0; at--) {
    effort.left--;
    if (frameAt(view, at) === null) continue;
    effort.left -= end - at;
    if (crc16(view, at, end - 2) === sum) return true;
  }
  return false;
}

function crc16(view: DataView, from: number, to: number): number {
  let sum = 0;
  for (let at = from; at < to; at++) {
    sum ^= view.getUint8(at) << 8;
    for (let bit = 0; bit < 8; bit++) sum = ((sum << 1) ^ (sum & 0x8000 ? 0x8005 : 0)) & 0xffff;
  }
  return sum;
}

function crc8(view: DataView, from: number, to: number): number {
  let sum = 0;
  for (let at = from; at < to; at++) {
    sum ^= view.getUint8(at);
    for (let bit = 0; bit < 8; bit++) sum = ((sum << 1) ^ (sum & 128 ? 7 : 0)) & 255;
  }
  return sum;
}

/**
 * A FLAC that was cut off, without the frame that was torn. Firefox refuses all
 * of it otherwise. Null for anything else.
 */
export function mendedFlac(file: ArrayBuffer): ArrayBuffer | null {
  const at = pastTag(new DataView(file));
  const view = new DataView(file, at);
  if (view.byteLength < 64 || text(view, 0, 4) !== 'fLaC' || !statedBy(file)?.cut) return null;
  const last = lastFrame(view);
  if (!last?.first) return null;
  const mended = file.slice(at, at + last.at);
  const head = new DataView(mended);
  head.setUint8(21, (head.getUint8(21) & 0xf0) | Math.floor(last.first / 2 ** 32));
  head.setUint32(22, last.first >>> 0);
  // The sum of all samples is no longer theirs. Zero means that it is not known.
  for (let i = 26; i < 42; i++) head.setUint8(i, 0);
  return mended;
}

/** “OggS” */
const OGGS = 0x4f676753;

function ogg(view: DataView): Stated {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let last = 0;
  for (let at = 0; at + 27 <= view.byteLength; ) {
    if (view.getUint32(at) !== OGGS) {
      // An unfinished download can end in millions of zeros.
      const next = bytes.indexOf(0x4f, at + 1);
      if (next < 0) break;
      at = next;
      continue;
    }
    last = view.getUint8(at + 5);
    const segments = view.getUint8(at + 26);
    if (at + 27 + segments > view.byteLength) return { seconds: null, cut: true };
    let size = 27 + segments;
    for (let i = 0; i < segments; i++) size += view.getUint8(at + 27 + i);
    at += size;
    if (at > view.byteLength) return { seconds: null, cut: true };
  }
  // The last page is marked as such.
  return { seconds: null, cut: (last & 4) === 0 };
}

function mp4(view: DataView): Stated {
  let [seconds, index, cut]: [number | null, boolean, boolean] = [null, false, false];
  for (let at = 0; at + 8 <= view.byteLength; ) {
    const short = view.getUint32(at);
    const size = short === 1 ? Number(view.getBigUint64(at + 8)) : short || view.byteLength - at;
    if (size < 8) break;
    const kind = text(view, at + 4, 4);
    if (kind === 'moov') {
      index = true;
      // Its first box is the one that says how long everything is.
      if (text(view, at + 12, 4) === 'mvhd') {
        const long = view.getUint8(at + 16) === 1;
        const scale = view.getUint32(at + (long ? 36 : 28));
        const length = long ? Number(view.getBigUint64(at + 40)) : view.getUint32(at + 32);
        if (scale > 0 && length > 0) seconds = length / scale;
      }
    }
    at += size;
    cut = at > view.byteLength;
  }
  cut ||= !index;
  // With a picture in it, the film can be longer than its sound.
  return { seconds: cut ? seconds : null, cut };
}

function webm(view: DataView): Stated | null {
  /** The value after its marker of length, and where it ends. All ones means unknown. */
  const size = (at: number) => {
    const first = view.getUint8(at);
    const length = Math.clz32(first) - 23;
    let value = first & (0xff >> length);
    let ones = value === 0xff >> length;
    for (let i = 1; i < length; i++) {
      const byte = view.getUint8(at + i);
      ones &&= byte === 0xff;
      value = value * 256 + byte;
    }
    return { value: ones ? null : value, end: at + length };
  };
  const head = size(4);
  if (head.value === null) return null;
  const segment = head.end + head.value;
  if (view.getUint32(segment) !== 0x18538067) return null;
  const { value, end } = size(segment + 4);
  return value === null ? null : { seconds: null, cut: end + value > view.byteLength };
}

/** Encoders put the number of frames into the first one, which holds no sound itself. */
function mp3(view: DataView): Stated | null {
  let at = 0;
  while (at < Math.min(4096, view.byteLength - 4) && view.getUint8(at) === 0) at++;
  const [first, second, third] = [0, 1, 2].map((i) => view.getUint8(at + i)) as [
    number,
    number,
    number,
  ];
  // Only layer 3 has such a frame.
  if (first !== 0xff || second >> 5 !== 7 || ((second >> 1) & 3) !== 1) return null;
  const version = (second >> 3) & 3;
  const rate = [44_100, 48_000, 32_000][(third >> 2) & 3];
  if (version === 1 || !rate) return null;
  const mono = view.getUint8(at + 3) >> 6 === 3;
  const side = version === 3 ? (mono ? 17 : 32) : mono ? 9 : 17;
  const tag = at + 4 + side;
  if (!['Xing', 'Info'].includes(text(view, tag, 4)) || !(view.getUint32(tag + 4) & 1)) return null;
  const samples = view.getUint32(tag + 8) * (version === 3 ? 1152 : 576);
  return { seconds: samples / (rate / (version === 3 ? 1 : version === 2 ? 2 : 4)), cut: false };
}
