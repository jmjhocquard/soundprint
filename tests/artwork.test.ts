import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Layer } from '../src/art/geometry.ts';
import type { ArtWanted } from '../src/scene/evaluate.ts';
import { ArtStore } from '../src/studio/artwork.ts';
import type { DrawingMessage, DrawingReply } from '../src/studio/drawing.worker.ts';
import { demoMap } from './support/sounds.ts';

/** What was sent to the worker, and a way to answer the oldest drawing. */
let asked: string[];
let answer: (layers: Layer[]) => void;

beforeEach(() => {
  asked = [];
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: ((event: { data: DrawingReply }) => void) | null = null;
      onerror = null;
      constructor() {
        answer = (layers) => this.onmessage?.({ data: { ok: true, layers } });
      }
      postMessage(message: DrawingMessage) {
        if (message.type === 'draw') asked.push(message.sound);
      }
      terminate() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const wanted = { id: 'art', key: 'one', sound: 'mine', request: { box: {} } } as ArtWanted;
const settled = () => new Promise((done) => setTimeout(done));

describe('artwork of a sound that turns out to be another', () => {
  it('is drawn again, even when it was being drawn already', async () => {
    const store = new ArtStore(() => {});
    store.addSound('mine', demoMap('ballast'));
    store.want([wanted]);
    expect(asked).toHaveLength(1);
    store.replaceSound('mine', demoMap('tidewater'));
    store.want([wanted]);
    answer([]);
    await settled();
    // The first answer was made from the wrong sound.
    expect(store.get('one')).toBeUndefined();
    expect(asked).toHaveLength(2);
    // And it does not count as an answer to the second question.
    store.want([wanted]);
    expect(asked).toHaveLength(2);
    answer([]);
    await settled();
    expect(store.get('one')).toEqual([]);
  });

  it('is drawn again for a file or a small picture too', async () => {
    const store = new ArtStore(() => {});
    store.addSound('mine', demoMap('ballast'));
    const right: Layer[] = [];
    const sample = store.sample(wanted, new AbortController().signal);
    store.replaceSound('mine', demoMap('tidewater'));
    answer([]);
    await settled();
    expect(asked).toHaveLength(2);
    answer(right);
    expect(await sample).toBe(right);
  });
});
