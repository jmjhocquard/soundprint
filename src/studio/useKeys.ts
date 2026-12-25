import { useEffect, useLayoutEffect, useRef } from 'react';
import { focusOf, type KeyHost, Keys } from './keys.ts';

/** Listens on the whole page, so that shortcuts work wherever the focus is. */
export function useKeys(host: KeyHost): void {
  const latest = useRef(host);
  useLayoutEffect(() => {
    latest.current = host;
  });

  useEffect(() => {
    const now = () => latest.current;
    const keys = new Keys({
      get editor() {
        return now().editor;
      },
      busy: () => now().busy(),
      cancel: () => now().cancel(),
      enter: (id) => now().enter(id),
      leave: () => now().leave(),
      tool: (tool) => now().tool(tool),
      place: () => now().place(),
      pan: (x, y) => now().pan(x, y),
      singles: () => now().singles(),
      toggle: (what) => now().toggle(what),
      previewing: () => now().previewing(),
      play: () => now().play(),
      glide: (on) => now().glide(on),
      moves: () => now().moves(),
      fit: () => now().fit(),
      zoomBy: (way) => now().zoomBy(way),
      zoomTo: (share) => now().zoomTo(share),
      look: () => now().look(),
      save: () => now().save(),
      open: () => now().open(),
      export: () => now().export(),
      help: () => now().help(),
    });
    const stop = new AbortController();
    const { signal } = stop;
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.defaultPrevented || event.isComposing) return;
        const press = {
          ...{ key: event.key, code: event.code, repeat: event.repeat },
          ...{ shift: event.shiftKey, alt: event.altKey, mod: event.ctrlKey || event.metaKey },
        };
        if (keys.down(press, focusOf(event.target))) event.preventDefault();
      },
      { signal },
    );
    window.addEventListener('keyup', ({ key }) => keys.up(key), { signal });
    // A key let go in another window is never heard of here.
    window.addEventListener('blur', () => keys.release(), { signal });
    return () => stop.abort();
  }, []);
}
