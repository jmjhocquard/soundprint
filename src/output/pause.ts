/** What long work tells whoever waits for it. */
export interface Waiting {
  /** Stops the work. What was made so far is thrown away. */
  signal?: AbortSignal | undefined;
  /** How much is done, from 0 to 1. */
  onStep?: ((share: number) => void) | undefined;
}

/** Long enough to get something done, short enough for a press to be answered. */
const TURN_MS = 40;

/**
 * Lets the page paint and listen now and then during long work, and ends the
 * work when it was stopped. A timer would do the same, but browsers hold timers
 * back to one a second in a window nobody looks at.
 */
export function pauses(signal?: AbortSignal): () => Promise<void> {
  let last = performance.now();
  return async () => {
    signal?.throwIfAborted();
    if (performance.now() - last < TURN_MS) return;
    await new Promise<void>((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        port1.close();
        resolve();
      };
      port2.postMessage(null);
    });
    last = performance.now();
    signal?.throwIfAborted();
  };
}
