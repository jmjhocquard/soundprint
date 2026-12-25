import { FontError } from '../text/engine.ts';

/**
 * Fonts come as TTF, OTF, WOFF or WOFF2. HarfBuzz reads only the first two,
 * so the others are unpacked. What a file is called does not matter: its first
 * four bytes say what it is.
 */

/** Unpacked fonts larger than this are refused, whatever the file claims. */
const MOST_BYTES = 64 * 1024 * 1024;
const MOST_TABLES = 128;

const tagOf = (view: DataView, at: number) =>
  String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));

export async function unpackFont(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  if (bytes.byteLength < 12) throw new FontError('This file is too short to be a font.');
  const view = new DataView(bytes);
  const tag = tagOf(view, 0);
  if (tag === 'OTTO' || tag === 'true' || view.getUint32(0) === 0x00010000) return bytes;
  if (tag === 'ttcf') {
    throw new FontError('This is a collection of several fonts. Export one of them first.');
  }
  if (tag === 'wOFF') return unpackWoff(view);
  if (tag === 'wOF2') {
    if (bytes.byteLength < 48) throw new FontError('This file is too short to be a font.');
    if (view.getUint32(16) > MOST_BYTES) throw new FontError('This font is too large.');
    const { default: decompress } = await import('woff2-encoder/decompress');
    try {
      const out = await decompress(bytes);
      if (out.byteLength > MOST_BYTES) throw new Error('Larger than it says.');
      return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
    } catch {
      throw new FontError('This WOFF2 file is damaged.');
    }
  }
  throw new FontError('This is not a TTF, OTF, WOFF or WOFF2 font.');
}

async function inflate(bytes: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  const out = new Uint8Array(size);
  let at = 0;
  const reader = stream.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    // Checked while it unpacks, so a small file cannot fill the memory.
    if (at + value.length > size) throw new FontError('This WOFF file is damaged.');
    out.set(value, at);
    at += value.length;
  }
  if (at !== size) throw new FontError('This WOFF file is damaged.');
  return out;
}

/** https://www.w3.org/TR/WOFF/ */
async function unpackWoff(view: DataView): Promise<ArrayBuffer> {
  const damaged = () => new FontError('This WOFF file is damaged.');
  const length = view.byteLength;
  if (length < 44) throw damaged();
  const count = view.getUint16(12);
  if (count === 0 || count > MOST_TABLES || length < 44 + count * 20) throw damaged();
  const tables = Array.from({ length: count }, (_, i) => {
    const at = 44 + i * 20;
    return {
      tag: view.getUint32(at),
      offset: view.getUint32(at + 4),
      packed: view.getUint32(at + 8),
      size: view.getUint32(at + 12),
      sum: view.getUint32(at + 16),
    };
  });
  let end = 12 + count * 16;
  for (const { offset, packed, size } of tables) {
    if (offset + packed > length || packed > size) throw damaged();
    end += (size + 3) & ~3;
  }
  if (end > MOST_BYTES) throw new FontError('This font is too large.');

  const out = new Uint8Array(end);
  const head = new DataView(out.buffer);
  const power = Math.floor(Math.log2(count));
  head.setUint32(0, view.getUint32(4));
  head.setUint16(4, count);
  head.setUint16(6, 2 ** power * 16);
  head.setUint16(8, power);
  head.setUint16(10, count * 16 - 2 ** power * 16);
  let at = 12 + count * 16;
  for (const [i, { tag, offset, packed, size, sum }] of tables.entries()) {
    const data = new Uint8Array(view.buffer as ArrayBuffer, view.byteOffset + offset, packed);
    try {
      out.set(packed < size ? await inflate(data, size) : data, at);
    } catch {
      throw damaged();
    }
    [tag, sum, at, size].forEach((value, n) => {
      head.setUint32(12 + i * 16 + n * 4, value);
    });
    at += (size + 3) & ~3;
  }
  return out.buffer;
}
