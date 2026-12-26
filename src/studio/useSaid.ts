import { useCallback, useEffect, useState } from 'react';
import type { Doc } from '../doc/types.ts';

/** What can be done about it, in the message itself. */
export interface Way {
  label: string;
  run(): void;
  /** The sheet that it is about. Once something else was done, the way is no longer offered. */
  doc?: Doc;
}

export interface Said {
  tone: 'note' | 'alert';
  text: string;
  way?: Way | undefined;
}

/** One message at a time. A note goes by itself, an alert waits to be read. */
export function useSaid() {
  const [said, setSaid] = useState<Said | null>(null);
  useEffect(() => {
    if (said?.tone !== 'note') return;
    let timer: ReturnType<typeof setTimeout>;
    const wait = (time: number) => {
      timer = setTimeout(() => {
        // Not while somebody points at it, or has its button in focus.
        if (document.querySelector('.messages:is(:hover, :focus-within)')) wait(1500);
        else setSaid(null);
      }, time);
    };
    // Long enough to read it slowly.
    wait(Math.max(6000, said.text.length * 90));
    return () => clearTimeout(timer);
  }, [said]);
  const note = useCallback((text: string, way?: Way) => setSaid({ tone: 'note', text, way }), []);
  const alert = useCallback((text: string, way?: Way) => setSaid({ tone: 'alert', text, way }), []);
  const hush = useCallback(() => setSaid(null), []);
  return { said, note, alert, hush };
}
