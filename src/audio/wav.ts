/** Reads just enough of a RIFF/WAVE header to plan decoding before allocating PCM. */

export interface WavInfo {
  sampleRate: number;
  channels: number;
  /** Seconds, from the bytes that are really in the file. */
  duration: number;
}

/** PCM, floating point, and either of them in the extensible form. */
const UNPACKED = [1, 3, 0xfffe];

export function readWavInfo(bytes: ArrayBuffer): WavInfo | null {
  const view = new DataView(bytes);
  if (view.byteLength < 12 || tag(view, 0) !== 'RIFF' || tag(view, 8) !== 'WAVE') return null;

  let format: { sampleRate: number; channels: number; frameBytes: number } | null = null;
  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const id = tag(view, offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= view.byteLength) {
      const channels = view.getUint16(body + 2, true);
      const bits = view.getUint16(body + 14, true);
      format = {
        channels,
        sampleRate: view.getUint32(body + 4, true),
        // Worked out, because decoders ignore the frame size the file states. Packed codecs have none.
        frameBytes: UNPACKED.includes(view.getUint16(body, true))
          ? channels * Math.ceil(bits / 8)
          : 0,
      };
    }
    if (id === 'data') {
      if (!format?.channels || !format.sampleRate || !format.frameBytes) return null;
      // Recorders that stream leave the size at zero or claim more than the file holds.
      const rest = view.byteLength - body;
      const length = size === 0 ? rest : Math.min(size, rest);
      return {
        sampleRate: format.sampleRate,
        channels: format.channels,
        duration: length / format.frameBytes / format.sampleRate,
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

/** 16-bit PCM, for playing back audio that was computed here. */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number): ArrayBuffer {
  const frames = channels[0]?.length ?? 0;
  const align = channels.length * 2;
  const buffer = new ArrayBuffer(44 + frames * align);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + frames * align, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * align, true);
  view.setUint16(32, align, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, frames * align, true);
  channels.forEach((data, c) => {
    for (let i = 0; i < frames; i++) {
      const sample = Math.max(-1, Math.min(1, data[i] as number));
      view.setInt16(44 + i * align + c * 2, Math.round(sample * 32_767), true);
    }
  });
  return buffer;
}
