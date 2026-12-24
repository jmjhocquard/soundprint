import { type ImportFailure, LIMITS } from '../audio/import.ts';
import { TITLE_MAX } from '../poster/options.ts';

const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024));

export function importMessage(reason: ImportFailure, fileBytes: number): string {
  switch (reason) {
    case 'empty':
      return 'That file has no audio in it. Choose another one.';
    case 'file-too-large':
      return `That file is ${megabytes(fileBytes)} MB. The limit is ${megabytes(LIMITS.fileBytes)} MB.`;
    case 'too-long':
      return `That track is too long. The limit is ${LIMITS.seconds / 60} minutes.`;
    case 'too-heavy':
      return `That file has too many channels to decode safely. Mix it down to stereo first.`;
    case 'unreadable':
      return "This browser can't read that file. Try a WAV or MP3.";
  }
}

/** Turns "night_bus-final.wav" into "night bus-final". */
export function titleFromFile(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '') || name;
  return Array.from(stem.replaceAll('_', ' ').replace(/\s+/g, ' ').trim())
    .slice(0, TITLE_MAX)
    .join('')
    .trim();
}

export function exportFileName(title: string, layout: string, extension: 'svg' | 'png'): string {
  const slug = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'soundprint'}-${layout}.${extension}`;
}
