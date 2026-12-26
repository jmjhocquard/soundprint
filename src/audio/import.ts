import { abortable } from './abortable.ts';
import { wavOfAiff } from './aiff.ts';
import { readChannelCount } from './channels.ts';
import { measureInWorker } from './measure.ts';
import { mp3Seconds } from './mp3.ts';
import type { SoundMap } from './soundmap.ts';
import { readWavInfo } from './wav.ts';
import { type Missing, mendedFlac, missingOf, type Stated, statedBy } from './whole.ts';

const MB = 1024 * 1024;

export const LIMITS = {
  fileBytes: 120 * MB,
  seconds: 10 * 60,
  /** Decoded audio is 32-bit float, so it is far larger than the file. */
  decodedBytes: 256 * MB,
} as const;

/** Used when the file does not state its own rate. Fixed, so results match across machines. */
const DEFAULT_RATE = 44_100;
const MIN_RATE = 8_000;
const MAX_RATE = 48_000;

export type ImportFailure =
  | 'empty'
  | 'file-too-large'
  | 'too-long'
  | 'too-heavy'
  | 'unknown-length'
  | 'unreadable'
  /** It could not be read, and it ends before it should. */
  | 'cut'
  | 'not-measured';

export class AudioImportError extends Error {
  override name = 'AudioImportError';
  readonly reason: ImportFailure;
  constructor(reason: ImportFailure, options?: ErrorOptions) {
    super(`Audio import failed: ${reason}`, options);
    this.reason = reason;
  }
}

export interface ImportOptions {
  signal: AbortSignal;
  /** Reports measuring from 0 to 1. Browsers do not report progress while decoding. */
  onProgress?: (progress: number) => void;
}

export interface Imported {
  map: SoundMap;
  /** Set when the file holds less than it should. */
  missing: Missing | null;
  /** What the browser can play: the file itself, or the same sound in a form it knows. */
  playable: File;
}

/**
 * Decodes and measures a local file. Little more than the small SoundMap outlives
 * this call: the file bytes are detached by the decoder, and the decoded buffer and
 * offline context go out of scope on return. An OfflineAudioContext holds no
 * audio device and has nothing to close.
 */
export async function importAudio(file: File, options: ImportOptions): Promise<Imported> {
  const { signal } = options;
  if (file.size === 0) throw new AudioImportError('empty');
  if (file.size > LIMITS.fileBytes) throw new AudioImportError('file-too-large');

  const original = await abortable(file.arrayBuffer(), signal);
  const stated = statedBy(original);
  const [unwrapped, mended] = [wavOfAiff(original), mendedFlac(original)];
  const bytes = unwrapped ?? mended ?? original;
  // Taken now, because the decoder empties the bytes it is given.
  const type = unwrapped ? 'audio/wav' : 'audio/flac';
  const playable = bytes === original ? file : new File([bytes], file.name, { type });
  const wav = readWavInfo(bytes);
  // The browser believes the header of an MP3, which can say anything or nothing.
  const seconds =
    wav?.duration ??
    mp3Seconds(bytes) ??
    (await abortable(probeDuration(playable, signal), signal).catch(blame(stated)));
  if (seconds > LIMITS.seconds) throw new AudioImportError('too-long');
  // Decoders call a WAV without samples broken, but it is only empty.
  if (wav && seconds === 0) throw new AudioImportError('empty');

  const rate = wav ? clamp(wav.sampleRate, MIN_RATE, MAX_RATE) : DEFAULT_RATE;
  const channelCount = wav?.channels ?? readChannelCount(bytes) ?? 2;
  if (seconds * rate * channelCount * 4 > LIMITS.decodedBytes) {
    throw new AudioImportError('too-heavy');
  }

  const buffer = await decodeInTurn(bytes, rate, signal).catch(blame(stated));
  // The header can be wrong, so check what really came out.
  if (buffer.duration > LIMITS.seconds) throw new AudioImportError('too-long');
  if (buffer.length * buffer.numberOfChannels * 4 > LIMITS.decodedBytes) {
    throw new AudioImportError('too-heavy');
  }

  if (buffer.length === 0) throw new AudioImportError('empty');
  try {
    const missing = missingOf(stated, buffer.duration);
    return { map: await measureInWorker(buffer, options), missing, playable };
  } catch (error) {
    if (signal.aborted) throw error;
    throw new AudioImportError('not-measured', { cause: error });
  }
}

/** Says why a file could not be read, where the file itself tells. */
const blame =
  (stated: Stated | null) =>
  (error: unknown): never => {
    const unreadable = error instanceof AudioImportError && error.reason === 'unreadable';
    throw unreadable && stated?.cut ? new AudioImportError('cut', { cause: error }) : error;
  };

/** Settles when the latest decode has. It never holds on to the decoded audio. */
let lastDecode: Promise<void> = Promise.resolve();

/**
 * Browsers cannot stop a decode, so a cancelled one keeps its memory until it
 * ends. Waiting for it keeps quick successive imports from piling up.
 */
async function decodeInTurn(
  bytes: ArrayBuffer,
  rate: number,
  signal: AbortSignal,
): Promise<AudioBuffer> {
  await abortable(lastDecode, signal);
  const work = decode(bytes, rate);
  lastDecode = work.then(
    () => {},
    () => {},
  );
  return abortable(work, signal);
}

async function decode(bytes: ArrayBuffer, rate: number): Promise<AudioBuffer> {
  try {
    return await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes);
  } catch (error) {
    throw new AudioImportError('unreadable', { cause: error });
  }
}

/** Asks the media element for the duration, so long files are refused before decoding. */
function probeDuration(file: File, signal: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = document.createElement('audio');
    const url = URL.createObjectURL(file);
    const listeners = new AbortController();
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      listeners.abort();
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      settle();
    };
    const fail = (reason: ImportFailure) => finish(() => reject(new AudioImportError(reason)));
    const timer = setTimeout(() => fail('unknown-length'), 8_000);
    const read = () => {
      const { duration } = audio;
      if (Number.isFinite(duration)) finish(() => resolve(duration));
      // Live recordings carry no duration. Seeking past the end makes the browser find it.
      else audio.currentTime = Number.MAX_SAFE_INTEGER;
    };
    const options = { signal: listeners.signal };
    audio.addEventListener('loadedmetadata', read, options);
    audio.addEventListener(
      'durationchange',
      () => {
        if (Number.isFinite(audio.duration)) read();
      },
      options,
    );
    audio.addEventListener('error', () => fail('unreadable'), options);
    signal.addEventListener('abort', () => fail('unreadable'), options);
    audio.preload = 'metadata';
    audio.src = url;
  });
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
