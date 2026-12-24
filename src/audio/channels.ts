/**
 * Finds the channel count that Opus, Vorbis and FLAC files state near their
 * start, in any container. Null for other formats and for a count of zero.
 * MP3 never has more than two.
 */
export function readChannelCount(bytes: ArrayBuffer): number | null {
  const head = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 65_536));
  const opus = find(head, 'OpusHead');
  if (opus >= 0) return head[opus + 9] || null;
  const vorbis = find(head, '\u0001vorbis');
  if (vorbis >= 0) return head[vorbis + 11] || null;
  const flac = find(head, 'fLaC');
  if (flac >= 0) {
    // STREAMINFO is always first. Its count is three bits, stored as one less.
    const packed = head[flac + 20];
    return packed === undefined ? null : ((packed >> 1) & 7) + 1;
  }
  return null;
}

function find(bytes: Uint8Array, text: string): number {
  for (let start = 0; start + text.length <= bytes.length; start++) {
    let i = 0;
    while (i < text.length && bytes[start + i] === text.charCodeAt(i)) i++;
    if (i === text.length) return start;
  }
  return -1;
}
