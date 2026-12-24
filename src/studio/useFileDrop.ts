import { useEffect, useEffectEvent, useState } from 'react';

/** Accepts a file dropped anywhere on the page. Returns true while one is held over it. */
export function useFileDrop(onFile: (file: File) => void): boolean {
  const [over, setOver] = useState(false);
  const drop = useEffectEvent(onFile);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    // Entering a child fires leave on its parent, so count both.
    let depth = 0;
    const carriesFile = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

    window.addEventListener(
      'dragenter',
      (event) => {
        if (!carriesFile(event)) return;
        event.preventDefault();
        depth++;
        setOver(true);
      },
      { signal },
    );
    window.addEventListener(
      'dragover',
      (event) => {
        if (carriesFile(event)) event.preventDefault();
      },
      { signal },
    );
    window.addEventListener(
      'dragleave',
      (event) => {
        if (!carriesFile(event)) return;
        depth = Math.max(0, depth - 1);
        if (depth === 0) setOver(false);
      },
      { signal },
    );
    window.addEventListener(
      'drop',
      (event) => {
        if (!carriesFile(event)) return;
        event.preventDefault();
        depth = 0;
        setOver(false);
        const file = event.dataTransfer?.files[0];
        if (file) drop(file);
      },
      { signal },
    );
    return () => controller.abort();
  }, []);

  return over;
}
