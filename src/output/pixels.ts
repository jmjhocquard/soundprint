/** How large a picture is, read from the first bytes of its file. */

export interface Size {
  width: number;
  height: number;
}

/**
 * Width and height as the file states them, before anything is unpacked: a few
 * megabytes can hold a picture that takes gigabytes. Null when they are not
 * where they belong.
 */
export function pixelsIn(bytes: Uint8Array): Size | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) =>
    at + 4 <= bytes.length ? String.fromCharCode(...bytes.subarray(at, at + 4)) : '';
  try {
    if (view.getUint32(0) === 0x89504e47 && tag(12) === 'IHDR') {
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (view.getUint16(0) === 0xffd8) return jpeg(view);
    if (tag(0) === 'GIF8') {
      return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    }
    if (tag(0) === 'RIFF' && tag(8) === 'WEBP') return webp(view, tag(12));
    if (view.getUint16(0) === 0x424d) {
      if (view.getUint32(14, true) === 12) {
        return { width: view.getUint16(18, true), height: view.getUint16(20, true) };
      }
      // Rows from the top down are stated as a height below zero.
      return { width: view.getInt32(18, true), height: Math.abs(view.getInt32(22, true)) };
    }
    if (tag(4) === 'ftyp') return avif(view, bytes);
  } catch {
    // It ends before it says.
  }
  return null;
}

function jpeg(view: DataView): Size | null {
  for (let at = 2; ; ) {
    if (view.getUint8(at) !== 0xff) return null;
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at++;
      continue;
    }
    // Every kind of frame. Those three between them are tables.
    const frame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (frame) return { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
    at += 2 + view.getUint16(at + 2);
  }
}

function webp(view: DataView, kind: string): Size | null {
  const three = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
  if (kind === 'VP8X') return { width: three(24) + 1, height: three(27) + 1 };
  if (kind === 'VP8L') {
    const bits = view.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (kind === 'VP8 ') {
    return {
      width: view.getUint16(26, true) & 0x3fff,
      height: view.getUint16(28, true) & 0x3fff,
    };
  }
  return null;
}

/** The largest of the pictures inside: a grid of tiles also states the size of a tile. */
function avif(view: DataView, bytes: Uint8Array): Size | null {
  let most: Size | null = null;
  const end = Math.min(bytes.length - 16, 65_536);
  for (let at = 0; at < end; at++) {
    if (view.getUint32(at) !== 0x69737065) continue;
    const size = { width: view.getUint32(at + 8), height: view.getUint32(at + 12) };
    if (!most || size.width * size.height > most.width * most.height) most = size;
  }
  return most;
}
