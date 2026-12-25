import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Unpacker } from '../src/fonts/woff2.ts';

/** A worker that answers only when a test does it. */
class Silent {
  static all: Silent[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string; preventDefault(): void }) => void) | null = null;
  readonly asked: number[] = [];
  ended = false;
  constructor() {
    Silent.all.push(this);
  }
  postMessage({ id }: { id: number }): void {
    this.asked.push(id);
  }
  terminate(): void {
    this.ended = true;
  }
  answer(id: number | null, bytes: ArrayBuffer | null = null): void {
    this.onmessage?.({ data: id === null ? { id } : { id, bytes } });
  }
}
const unpacker = () => new Unpacker(() => new Silent() as unknown as Worker, 1000);
const font = new ArrayBuffer(8);

describe('unpacking fonts beside the page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Silent.all = [];
  });
  afterEach(() => void vi.useRealTimers());

  it('gives every file its own answer, whatever the order', async () => {
    const one = unpacker();
    const [a, b] = [one.unpack(font), one.unpack(font)];
    const [worker] = Silent.all as [Silent];
    const [first, second] = worker.asked as [number, number];
    const out = new ArrayBuffer(3);
    worker.answer(second, out);
    worker.answer(first, null);
    expect(await b).toBe(out);
    expect(await a).toBeNull();
    expect(Silent.all).toHaveLength(1);
    // With nothing to do it may be as silent as it likes.
    vi.advanceTimersByTime(10_000);
    expect(worker.ended).toBe(false);
  });

  it('waits for no one that cannot work, and starts again for the next font', async () => {
    const one = unpacker();
    const ways: ((worker: Silent) => void)[] = [
      (worker) => worker.answer(null),
      (worker) => worker.onerror?.({ message: 'gone', preventDefault() {} }),
      () => vi.advanceTimersByTime(1001),
    ];
    for (const [i, fail] of ways.entries()) {
      const both = [one.unpack(font), one.unpack(font)].map((job) => expect(job).rejects.toThrow());
      const worker = Silent.all[i] as Silent;
      fail(worker);
      await Promise.all(both);
      expect(worker.ended).toBe(true);
    }
    const last = one.unpack(font);
    (Silent.all[3] as Silent).answer((Silent.all[3] as Silent).asked[0] as number, font);
    expect(await last).toBe(font);
  });

  it('is patient as long as answers come', async () => {
    const one = unpacker();
    const jobs = [one.unpack(font), one.unpack(font), one.unpack(font)];
    const worker = Silent.all[0] as Silent;
    for (const id of worker.asked) {
      vi.advanceTimersByTime(900);
      worker.answer(id, font);
    }
    expect(await Promise.all(jobs)).toEqual([font, font, font]);
  });
});
