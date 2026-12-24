import { type ImportFailure, LIMITS } from '../audio/import.ts';
import { TITLE_MAX } from '../sheet/options.ts';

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
    case 'unknown-length':
      return "This browser can't tell how long that file is. Convert it to WAV or MP3.";
    case 'not-measured':
      return 'The sound was read, but measuring it failed. Reload the page and try again.';
    case 'unreadable':
      return "This browser can't read that file. Try a WAV or MP3.";
  }
}

/** Turns "night_bus-final.wav" into "night bus-final". */
export function titleFromFile(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '') || name;
  // The field counts UTF-16 units, so stop at the last whole character that fits.
  let title = '';
  for (const { segment } of new Intl.Segmenter().segment(stem.replace(/[_\s]+/g, ' ').trim())) {
    if (title.length + segment.length > TITLE_MAX) break;
    title += segment;
  }
  return title.trim();
}

/** Turns a title into something every file system takes. */
export const slugOf = (title: string): string =>
  title
    .normalize('NFD')
    // Only Latin letters lose their accents. In other scripts the marks change the word.
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

export const exportFileName = (
  title: string,
  layout: string,
  extension: 'svg' | 'png' | 'pdf',
): string => `${slugOf(title) || 'soundprint'}-${layout}.${extension}`;
