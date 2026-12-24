import { useCallback, useEffect, useRef, useState } from 'react';
import type { Analysis } from '../audio/analyse.ts';
import { DEMO_RATE, renderDemo } from '../audio/demo.ts';
import { AudioImportError, importAudio, measure } from '../audio/import.ts';
import { loadTypesetter } from '../poster/fonts.ts';
import type { Typesetter } from '../poster/typesetter.ts';
import { importMessage } from './messages.ts';

export interface Source {
  kind: 'demo' | 'file';
  name: string;
  analysis: Analysis;
}

export type Activity =
  | { state: 'idle' }
  | { state: 'reading'; name: string; progress: number }
  | { state: 'failed'; name: string; message: string };

interface Opening {
  demo: Source;
  type: Typesetter;
}

export const DEMO_TITLE = 'Ballast';

/** Loads the poster fonts and measures the demo. Both are needed before the first poster. */
export function useOpening() {
  const [opening, setOpening] = useState<Opening | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([loadTypesetter(), measure(renderDemo(), DEMO_RATE, { signal })])
      .then(([type, analysis]) => {
        if (signal.aborted) return;
        setOpening({ type, demo: { kind: 'demo', name: 'ballast (demo)', analysis } });
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);

  return { opening, failed };
}

/** Imports one file at a time. A new import or a cancel drops the one in flight. */
export function useImport(onImported: (source: Source) => void) {
  const [activity, setActivity] = useState<Activity>({ state: 'idle' });
  const running = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    running.current?.abort();
    running.current = null;
    setActivity({ state: 'idle' });
  }, []);

  useEffect(() => () => running.current?.abort(), []);

  const start = async (file: File) => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setActivity({ state: 'reading', name: file.name, progress: 0 });
    try {
      const analysis = await importAudio(file, {
        signal,
        onProgress: (progress) => {
          if (!signal.aborted) setActivity({ state: 'reading', name: file.name, progress });
        },
      });
      if (signal.aborted) return;
      setActivity({ state: 'idle' });
      onImported({ kind: 'file', name: file.name, analysis });
    } catch (error) {
      if (signal.aborted) return;
      const reason = error instanceof AudioImportError ? error.reason : 'unreadable';
      setActivity({ state: 'failed', name: file.name, message: importMessage(reason, file.size) });
    }
  };

  const dismiss = () =>
    setActivity((current) => (current.state === 'failed' ? { state: 'idle' } : current));

  return { activity, start, cancel, dismiss };
}
