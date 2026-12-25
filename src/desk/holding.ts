import type { PointerEvent } from 'react';
import type { Editor } from '../editor/editor.ts';

/**
 * Everything a held slider did is one step. The pointer can be let go anywhere.
 * For the element around the sliders.
 */
export const holding = (editor: Editor) => ({
  onPointerDown: (event: PointerEvent) => {
    if (event.button !== 0) return;
    const stop = new AbortController();
    const end = () => {
      stop.abort();
      // After the slider has had its last word.
      queueMicrotask(() => editor.settle());
    };
    window.addEventListener('pointerup', end, { signal: stop.signal });
    window.addEventListener('pointercancel', end, { signal: stop.signal });
  },
  onBlur: () => editor.settle(),
  onKeyUp: ({ target }: { target: EventTarget }) => {
    if (target instanceof HTMLInputElement && target.type === 'range') editor.settle();
  },
});
