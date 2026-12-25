import type { Woff2Message, Woff2Reply } from './woff2.worker.ts';

interface Job {
  resolve(bytes: ArrayBuffer | null): void;
  reject(reason: Error): void;
}

/**
 * Unpacks WOFF2 in a worker. The decoder writes functions as text and has the
 * browser evaluate them, which the content policy of the page rightly forbids.
 * A worker has a scope of its own and never touches the page, and the page
 * stays quick while a large font is unpacked.
 */
class Unpacker {
  readonly #jobs = new Map<number, Job>();
  #worker: Worker | null = null;
  #last = 0;

  /** Resolves to null when the file is damaged. Rejects when nothing can be unpacked at all. */
  unpack(bytes: ArrayBuffer): Promise<ArrayBuffer | null> {
    return new Promise((resolve, reject) => {
      const id = ++this.#last;
      this.#jobs.set(id, { resolve, reject });
      const message: Woff2Message = { id, bytes };
      this.#started().postMessage(message);
    });
  }

  #started(): Worker {
    if (this.#worker) return this.#worker;
    const worker = new Worker(new URL('./woff2.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Woff2Reply>) => {
      this.#jobs.get(data.id)?.resolve(data.bytes);
      this.#jobs.delete(data.id);
    };
    worker.onerror = (event) => {
      // Nothing it was given will be answered. The next font starts a new one.
      event.preventDefault();
      worker.terminate();
      this.#worker = null;
      const jobs = [...this.#jobs.values()];
      this.#jobs.clear();
      for (const { reject } of jobs) reject(new Error(event.message || 'The worker stopped.'));
    };
    this.#worker = worker;
    return worker;
  }
}

const unpacker = new Unpacker();

/** What unpacks WOFF2. Tests have no workers and put the decoder itself here. */
export const woff2 = {
  unpack: (bytes: ArrayBuffer): Promise<ArrayBuffer | null> => unpacker.unpack(bytes),
};
