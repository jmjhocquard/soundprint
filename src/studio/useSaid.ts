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
    const timer = setTimeout(() => setSaid(null), 6000);
    return () => clearTimeout(timer);
  }, [said]);
  const note = useCallback((text: string) => setSaid({ tone: 'note', text }), []);
  const alert = useCallback((text: string) => setSaid({ tone: 'alert', text }), []);
  const hush = useCallback(() => setSaid(null), []);
  return { said, note, alert, hush };
}
