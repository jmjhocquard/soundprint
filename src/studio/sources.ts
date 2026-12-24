import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DEMOS, type DemoId } from '../audio/demos.ts';
import { AudioImportError, importAudio } from '../audio/import.ts';
import { measureDemo } from '../audio/measure.ts';
import type { SoundMap } from '../audio/soundmap.ts';
import { importMessage } from './messages.ts';

export interface Source {
  /** Unique for each load, even of the same file. */
  id: string;
  kind: 'demo' | 'file';
  demo?: DemoId;
  /** File name, or the demo's title. */
  name: string;
  map: SoundMap;
  /** Points at audio in this page's own memory. */
  url: string;
}

export type Activity =
  | { state: 'idle' }
  | { state: 'reading'; name: string; progress: number }
  | { state: 'failed'; name: string; message: string };

let serial = 0;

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
      const map = await importAudio(file, { signal, onProgress });
      return {
        id: `sound-${++serial}`,
        kind: 'file',
        name: file.name,
        map,
        url: URL.createObjectURL(file),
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
