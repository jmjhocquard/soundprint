import { useCallback, useEffect, useState } from 'react';

export interface Said {
  tone: 'note' | 'alert';
  text: string;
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
  const note = useCallback((text: string) => setSaid({ tone: 'note', text }), []);
  const alert = useCallback((text: string) => setSaid({ tone: 'alert', text }), []);
  const hush = useCallback(() => setSaid(null), []);
  return { said, note, alert, hush };
}
