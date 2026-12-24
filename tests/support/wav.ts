/** Encodes 16-bit PCM WAV files for fixtures. */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number): Uint8Array {
  const frames = channels[0]?.length ?? 0;
  const blockAlign = channels.length * 2;
  const size = frames * blockAlign;
  const view = new DataView(new ArrayBuffer(44 + size));
  const tag = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  tag(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, size, true);
  for (let i = 0; i < frames; i++) {
    channels.forEach((data, channel) => {
      const sample = Math.max(-1, Math.min(1, data[i] ?? 0));
      view.setInt16(44 + i * blockAlign + channel * 2, Math.round(sample * 32767), true);
    });
  }
  return new Uint8Array(view.buffer);
}

export function sine(seconds: number, sampleRate: number, hertz: number, level = 1): Float32Array {
  return Float32Array.from(
    { length: Math.round(seconds * sampleRate) },
    (_, i) => level * Math.sin((2 * Math.PI * hertz * i) / sampleRate),
  );
}
