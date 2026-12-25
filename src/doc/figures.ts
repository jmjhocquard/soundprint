import type { Range } from '../art/passage.ts';
import { type SoundMap, toDecibels } from '../audio/soundmap.ts';

const isWhole = ({ from, to }: Range) => from <= 0 && to >= 1;

/** Peak and RMS of the passage in dBFS. Its edges are as fine as the envelopes: 1/2048 of the file. */
export function levelsOf(map: SoundMap, range: Range): { peak: number; rms: number } {
  if (isWhole(range)) return { peak: toDecibels(map.peak), rms: toDecibels(map.rms) };
  const columns = map.peakEnvelope.length;
  const from = Math.min(columns - 1, Math.floor(range.from * columns));
  const to = Math.max(from + 1, Math.ceil(range.to * columns));
  const energy = map.rmsEnvelope.subarray(from, to).reduce((sum, value) => sum + value ** 2, 0);
  return {
    peak: toDecibels(map.peakEnvelope.subarray(from, to).reduce((a, b) => Math.max(a, b), 0)),
    rms: toDecibels(Math.sqrt(energy / (to - from))),
  };
}

export function formatDuration(seconds: number): string {
  if (seconds > 0 && seconds < 1) return `${seconds.toFixed(3)} s`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function formatChannels(count: number): string {
  if (count === 1) return 'Mono';
  if (count === 2) return 'Stereo';
  return `${count} channels`;
}

export function formatDecibels(value: number): string {
  if (!Number.isFinite(value)) return '\u2212inf';
  const text = Math.abs(value).toFixed(1);
  return value < 0 && text !== '0.0' ? `\u2212${text}` : text;
}
