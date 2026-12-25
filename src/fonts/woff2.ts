import type { Woff2Message, Woff2Reply } from './woff2.worker.ts';

interface Job {
  resolve(bytes: ArrayBuffer | null): void;
  reject(reason: Error): void;
}

/** After so long without any answer nothing more will come. Even a slow phone unpacks a font in seconds. */
const PATIENCE = 45_000;

/**
 * Unpacks WOFF2 in a worker. The decoder writes functions as text and has the
 * browser evaluate them, which the content policy of the page rightly forbids.
 * A worker has a scope of its own and never touches the page, and the page
 * stays quick while a large font is unpacked.
 */
export class Unpacker {
  readonly #jobs = new Map<number, Job>();
  readonly #start: () => Worker;
  readonly #patience: number;
  #worker: Worker | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #last = 0;

  constructor(start: () => Worker, patience = PATIENCE) {
    this.#start = start;
    this.#patience = patience;
  }

  /** Resolves to null when the file is damaged. Rejects when nothing can be unpacked at all. */
  unpack(bytes: ArrayBuffer): Promise<ArrayBuffer | null> {
    return new Promise((resolve, reject) => {
      const id = ++this.#last;
      this.#jobs.set(id, { resolve, reject });
      const message: Woff2Message = { id, bytes };
      this.#started().postMessage(message);
      if (this.#jobs.size === 1) this.#wait();
    });
  }

  #started(): Worker {
    if (this.#worker) return this.#worker;
    const worker = this.#start();
    worker.onmessage = ({ data }: MessageEvent<Woff2Reply>) => {
      if (data.id === null) return this.#give(worker, 'The decoder did not start.');
      this.#jobs.get(data.id)?.resolve(data.bytes);
      this.#jobs.delete(data.id);
      this.#wait();
    };
    worker.onerror = (event) => {
      event.preventDefault();
      this.#give(worker, event.message || 'The worker stopped.');
    };
    this.#worker = worker;
    return worker;
  }

  #wait(): void {
    clearTimeout(this.#timer);
    const worker = this.#worker;
    if (!worker || this.#jobs.size === 0) return;
    this.#timer = setTimeout(
      () => this.#give(worker, 'The worker does not answer.'),
      this.#patience,
    );
  }

  /** Nothing the worker was given will be answered. The next font starts a new one. */
  #give(worker: Worker, why: string): void {
    if (worker !== this.#worker) return;
    clearTimeout(this.#timer);
    worker.terminate();
    this.#worker = null;
    const jobs = [...this.#jobs.values()];
    this.#jobs.clear();
    for (const { reject } of jobs) reject(new Error(why));
  }
}

const unpacker = new Unpacker(
  () => new Worker(new URL('./woff2.worker.ts', import.meta.url), { type: 'module' }),
);

/** What unpacks WOFF2. Tests have no workers and put the decoder itself here. */
export const woff2 = {
  unpack: (bytes: ArrayBuffer): Promise<ArrayBuffer | null> => unpacker.unpack(bytes),
};
