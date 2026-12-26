import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DEMOS, type DemoId } from '../audio/demos.ts';
import { AudioImportError, importAudio } from '../audio/import.ts';
import { measureDemo } from '../audio/measure.ts';
import type { SoundMap } from '../audio/soundmap.ts';
import type { Missing } from '../audio/whole.ts';
import { importMessage } from './messages.ts';

export interface Source {
  /** Unique for each load, even of the same file. */
  id: string;
  kind: 'demo' | 'file';
  demo?: DemoId;
  /** The same for the same file, whenever it is opened. */
  key?: string;
  /** File name, or the demo's title. */
  name: string;
  map: SoundMap;
  /** Points at audio in this page's own memory. */
  url: string;
  /** What it is played from. Demos have none. */
  file?: File;
  /** Set when the file held less than it should. */
  missing?: Missing;
}

export type Activity =
  | { state: 'idle' }
  | { state: 'reading'; name: string; progress: number }
  | { state: 'failed'; name: string; message: string };

let serial = 0;

const PIECE = 1 << 23;

/**
 * A name for what is in a file. All of it counts: parts exported from one song
 * are equally long, and often silent at both ends. It goes piece by piece, so
 * that a long file is not in memory once more. Only a page that came over a
 * safe connection can do this.
 */
export async function keyOf(file: Blob): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;
  const digest = async (part: Blob) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', await part.arrayBuffer()));
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  for (let at = 0; at < file.size; at += PIECE) {
    pieces.push(await digest(file.slice(at, at + PIECE)));
  }
  const letters = [...(await digest(new Blob(pieces))).subarray(0, 16)];
  return `s-${letters.map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

/** A file that cannot even be opened is unreadable. A demo that fails is our own fault. */
const failureOf = (error: unknown, file: boolean) =>
  error instanceof AudioImportError ? error.reason : file ? 'unreadable' : 'not-measured';

export async function loadDemo(id: DemoId, signal: AbortSignal): Promise<Source> {
  const demo = DEMOS.find((item) => item.id === id);
  if (!demo) throw new RangeError(`Unknown demo: ${id}`);
  const { map, wav } = await measureDemo(id, signal);
  return {
    id: `sound-${++serial}`,
    kind: 'demo',
    demo: id,
    name: demo.title,
    map,
    url: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })),
  };
}

/** Loads one sound at a time. A new load or a cancel drops the one in flight. */
export function useLoader(onLoaded: (source: Source) => void) {
  const [activity, setActivity] = useState<Activity>({ state: 'idle' });
  const running = useRef<AbortController | null>(null);
  // A load can outlast many renders. It reports to the newest one.
  const report = useRef(onLoaded);
  useLayoutEffect(() => {
    report.current = onLoaded;
  });

  const cancel = useCallback(() => {
    running.current?.abort();
    running.current = null;
    setActivity({ state: 'idle' });
  }, []);

  useEffect(() => () => running.current?.abort(), []);

  const run = async (
    name: string,
    size: number,
    work: (signal: AbortSignal, onProgress: (progress: number) => void) => Promise<Source>,
  ) => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setActivity({ state: 'reading', name, progress: 0 });
    try {
      const source = await work(signal, (progress) => {
        if (!signal.aborted) setActivity({ state: 'reading', name, progress });
      });
      if (signal.aborted) return URL.revokeObjectURL(source.url);
      setActivity({ state: 'idle' });
      report.current(source);
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, size > 0);
      setActivity({ state: 'failed', name, message: importMessage(reason, size) });
    }
  };

  const openFile = (file: File) =>
    run(file.name, file.size, async (signal, onProgress) => {
      const { map, missing, playable } = await importAudio(file, { signal, onProgress });
      const key = await keyOf(file);
      return {
        id: `sound-${++serial}`,
        kind: 'file',
        ...(key && { key }),
        name: file.name,
        map,
        url: URL.createObjectURL(playable),
        file: playable,
        ...(missing && { missing }),
      };
    });

  const openDemo = (id: DemoId) => {
    const name = DEMOS.find((demo) => demo.id === id)?.title ?? id;
    return run(name, 0, (signal) => loadDemo(id, signal));
  };

  const dismiss = useCallback(
    () => setActivity((current) => (current.state === 'failed' ? { state: 'idle' } : current)),
    [],
  );

  return { activity, openFile, openDemo, cancel, dismiss };
}
