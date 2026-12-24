import { type Analysis, toDecibels } from '../audio/analyse.ts';

/** Every figure printed on a poster. All of them are measured, none are decoration. */
export interface Figures {
  name: string;
  duration: string;
  channels: string;
  peak: string;
  rms: string;
  crest: string;
}

export function figures(analysis: Analysis, fileName: string): Figures {
  const peak = toDecibels(analysis.peak);
  const rms = toDecibels(analysis.rms);
  return {
    name: shorten(fileName, 18),
    duration: formatDuration(analysis.duration),
    channels: formatChannels(analysis.channels),
    peak: `Peak ${formatDecibels(peak)} dBFS`,
    rms: `RMS ${formatDecibels(rms)} dBFS`,
    crest: Number.isFinite(peak) ? `Crest ${(peak - rms).toFixed(1)} dB` : 'Crest n/a',
  };
}

export function formatDuration(seconds: number): string {
  if (seconds < 1) return `${seconds.toFixed(3)} s`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function formatChannels(count: number): string {
  if (count === 1) return 'Mono';
  if (count === 2) return 'Stereo';
  return `${count} channels`;
}

function formatDecibels(value: number): string {
  if (!Number.isFinite(value)) return '\u2212inf';
  const text = Math.abs(value).toFixed(1);
  return value < 0 && text !== '0.0' ? `\u2212${text}` : text;
}

/** Cuts the middle, so the start and the extension both stay readable. */
export function shorten(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const tail = Math.floor((max - 1) / 2);
  return `${chars.slice(0, max - 1 - tail).join('')}\u2026${chars.slice(-tail).join('')}`;
}
