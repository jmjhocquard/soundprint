import type { AnalysisReply, AnalysisRequest } from './analysis.worker.ts';
import type { DemoId } from './demos.ts';
import type { ImportOptions } from './import.ts';
import type { SoundMap } from './soundmap.ts';

/** About six seconds of audio. One chunk is copied at a time, never the whole file. */
const CHUNK = 1 << 18;

function startWorker(signal: AbortSignal) {
  const worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
  // Stopping the worker is what makes cancelling immediate.
  const stop = () => worker.terminate();
  signal.addEventListener('abort', stop, { once: true });
  return {
    ask(request: AnalysisRequest, transfer: Transferable[] = []): Promise<AnalysisReply> {
      return new Promise((resolve, reject) => {
        if (signal.aborted) return reject(signal.reason);
        const abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        worker.onmessage = ({ data }: MessageEvent<AnalysisReply>) => {
          signal.removeEventListener('abort', abort);
          resolve(data);
        };
        worker.onerror = (event) => {
          signal.removeEventListener('abort', abort);
          reject(new Error(event.message || 'The analysis stopped.'));
        };
        worker.postMessage(request, transfer);
      });
    },
    close() {
      signal.removeEventListener('abort', stop);
      worker.terminate();
    },
  };
}

/** Hands decoded audio to a worker in pieces, so the page stays responsive. */
export async function measureInWorker(
  buffer: AudioBuffer,
  { signal, onProgress }: ImportOptions,
): Promise<SoundMap> {
  const worker = startWorker(signal);
  try {
    const { length: frames, numberOfChannels: channels, sampleRate: rate } = buffer;
    await worker.ask({ type: 'start', frames, channels, rate });
    for (let start = 0; start < frames; start += CHUNK) {
      const data = Array.from({ length: channels }, (_, c) => {
        const part = new Float32Array(Math.min(CHUNK, frames - start));
        buffer.copyFromChannel(part, c, start);
        return part;
      });
      await worker.ask(
        { type: 'chunk', data },
        data.map((part) => part.buffer),
      );
      onProgress?.(Math.min(1, (start + CHUNK) / frames));
    }
    const reply = await worker.ask({ type: 'finish' });
    if (reply.type !== 'done') throw new Error('The analysis ended early.');
    return reply.map;
  } finally {
    worker.close();
  }
}

/** Computes and measures a built-in piece. Returns it as a WAV file as well, for playback. */
export async function measureDemo(
  id: DemoId,
  signal: AbortSignal,
): Promise<{ map: SoundMap; wav: ArrayBuffer }> {
  const worker = startWorker(signal);
  try {
    const reply = await worker.ask({ type: 'demo', id });
    if (reply.type !== 'done' || !reply.wav) throw new Error('The demo did not render.');
    return { map: reply.map, wav: reply.wav };
  } finally {
    worker.close();
  }
}
