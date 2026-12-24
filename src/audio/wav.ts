/** Reads just enough of a RIFF/WAVE header to plan decoding before allocating PCM. */

export interface WavInfo {
  sampleRate: number;
  channels: number;
  /** Seconds, from the bytes that are really in the file. */
  duration: number;
}

export function readWavInfo(bytes: ArrayBuffer): WavInfo | null {
  const view = new DataView(bytes);
  if (view.byteLength < 12 || tag(view, 0) !== 'RIFF' || tag(view, 8) !== 'WAVE') return null;

  let format: { sampleRate: number; channels: number; blockAlign: number } | null = null;
  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const id = tag(view, offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= view.byteLength) {
      format = {
        channels: view.getUint16(body + 2, true),
        sampleRate: view.getUint32(body + 4, true),
        blockAlign: view.getUint16(body + 12, true),
      };
    }
    if (id === 'data') {
      if (!format?.channels || !format.sampleRate || !format.blockAlign) return null;
      // Streamed files often claim a data size larger than the file itself.
      const length = Math.min(size, view.byteLength - body);
      return {
        sampleRate: format.sampleRate,
        channels: format.channels,
        duration: length / format.blockAlign / format.sampleRate,
      };
    }
    offset = body + size + (size % 2);
  }
  return null;
}

function tag(view: DataView, offset: number): string {
  let text = '';
  for (let i = 0; i < 4; i++) text += String.fromCharCode(view.getUint8(offset + i));
  return text;
}
