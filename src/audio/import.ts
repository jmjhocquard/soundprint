import { type Analysis, analyseInSteps, EmptyAudioError } from './analyse.ts';
import { readChannelCount } from './channels.ts';
import { readWavInfo } from './wav.ts';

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
  'empty' | 'file-too-large' | 'too-long' | 'too-heavy' | 'unknown-length' | 'unreadable';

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

/**
 * Decodes and measures a local file. Only the small Analysis outlives this
 * call: the file bytes are detached by the decoder, and the decoded buffer and
 * offline context go out of scope on return. An OfflineAudioContext holds no
 * audio device and has nothing to close.
 */
export async function importAudio(file: File, options: ImportOptions): Promise<Analysis> {
  const { signal } = options;
  if (file.size === 0) throw new AudioImportError('empty');
  if (file.size > LIMITS.fileBytes) throw new AudioImportError('file-too-large');

  const bytes = await abortable(file.arrayBuffer(), signal);
  const wav = readWavInfo(bytes);
  const seconds = wav ? wav.duration : await abortable(probeDuration(file, signal), signal);
  if (seconds > LIMITS.seconds) throw new AudioImportError('too-long');

  const rate = wav ? clamp(wav.sampleRate, MIN_RATE, MAX_RATE) : DEFAULT_RATE;
  const channelCount = wav?.channels ?? readChannelCount(bytes) ?? 2;
  if (seconds * rate * channelCount * 4 > LIMITS.decodedBytes) {
    throw new AudioImportError('too-heavy');
  }

  const buffer = await decodeInTurn(bytes, rate, signal);
  // The header can be wrong, so check what really came out.
  if (buffer.duration > LIMITS.seconds) throw new AudioImportError('too-long');
  if (buffer.length * buffer.numberOfChannels * 4 > LIMITS.decodedBytes) {
    throw new AudioImportError('too-heavy');
  }

  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
    buffer.getChannelData(i),
  );
  return measure(channels, buffer.sampleRate, options);
}

/** Analyses PCM in short slices so the page stays responsive and can cancel. */
export async function measure(
  channels: readonly Float32Array[],
  sampleRate: number,
  { signal, onProgress }: ImportOptions,
): Promise<Analysis> {
  try {
    const steps = analyseInSteps(channels, sampleRate, 32);
    let sliceEnd = performance.now() + 12;
    for (;;) {
      const step = steps.next();
      if (step.done) return step.value;
      if (performance.now() < sliceEnd) continue;
      onProgress?.(step.value);
      await nextTask();
      signal.throwIfAborted();
      sliceEnd = performance.now() + 12;
    }
  } catch (error) {
    if (error instanceof EmptyAudioError) throw new AudioImportError('empty', { cause: error });
    throw error;
  }
}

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

/** Rejects as soon as the signal aborts. The browser may still finish the work unseen. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
