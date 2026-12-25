import type { ArtRequest } from '../art/generate.ts';
import type { Layer } from '../art/geometry.ts';
import type { SoundMap } from '../audio/soundmap.ts';
import type { DrawingMessage, DrawingReply } from './drawing.worker.ts';

interface Job {
  sound: string;
  request: ArtRequest;
  settle: (layers: Layer[] | null) => void;
  fail: (reason: Error) => void;
}

/** Starts the name of a lane that can wait, such as one for a small sample. */
export const BEHIND = '~';

/**
 * Draws in a worker, one job at a time. Each lane keeps only its newest
 * waiting job, so a fast drag never builds a queue. The main lane goes first,
 * and those that start with `BEHIND` wait for all others.
 */
export class Drawing {
  readonly #worker = new Worker(new URL('./drawing.worker.ts', import.meta.url), {
    type: 'module',
  });
  readonly #waiting = new Map<string, Job>();
  #running: Job | null = null;
  #answered = false;
  /** Set when the worker never started. Nothing sent to it will be answered. */
  #broken: Error | null = null;

  constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<DrawingReply>) => {
      this.#answered = true;
      if (data.ok) this.#running?.settle(data.layers);
      else this.#running?.fail(new Error(data.reason));
      this.#finish();
    };
    this.#worker.onerror = (event) => {
      const reason = new Error(event.message || 'The drawing worker stopped.');
      if (!this.#answered) this.#broken = reason;
      this.#running?.fail(reason);
      this.#finish();
    };
  }

  /** The worker never started, so no settings can be drawn until the page loads again. */
  get broken(): boolean {
    return this.#broken !== null;
  }

  addSound(sound: string, map: SoundMap): void {
    this.#send({ type: 'sound', sound, map });
  }

  forget(sound: string): void {
    this.#send({ type: 'forget', sound });
  }

  /** Resolves to null when a newer job took the place of this one. Rejects if it cannot be drawn. */
  draw(lane: string, sound: string, request: ArtRequest): Promise<Layer[] | null> {
    return new Promise((settle, fail) => {
      this.#waiting.get(lane)?.settle(null);
      this.#waiting.set(lane, { sound, request, settle, fail });
      this.#next();
    });
  }

  /** Gives up a job that has not begun. */
  drop(lane: string): void {
    this.#waiting.get(lane)?.settle(null);
    this.#waiting.delete(lane);
  }

  close(): void {
    this.#worker.terminate();
  }

  #finish(): void {
    this.#running = null;
    this.#next();
  }

  #next(): void {
    if (this.#running) return;
    if (this.#broken) {
      for (const job of this.#waiting.values()) job.fail(this.#broken);
      this.#waiting.clear();
      return;
    }
    const lanes = [...this.#waiting.keys()];
    const lane = this.#waiting.has('main')
      ? 'main'
      : (lanes.find((name) => !name.startsWith(BEHIND)) ?? lanes[0]);
    if (lane === undefined) return;
    const job = this.#waiting.get(lane) as Job;
    this.#waiting.delete(lane);
    this.#running = job;
    this.#send({ type: 'draw', sound: job.sound, request: job.request });
  }

  #send(message: DrawingMessage): void {
    this.#worker.postMessage(message);
  }
}
