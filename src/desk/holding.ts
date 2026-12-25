import type { PointerEvent } from 'react';
import type { Editor } from '../editor/editor.ts';

/** Editors with a pointer held down on one of their controls. */
const held = new WeakSet<Editor>();

/**
 * Everything a held slider did is one step. The pointer can be let go anywhere.
 * For the element around the sliders.
 */
export const holding = (editor: Editor) => ({
  // Before the slider hears of it, because its first change can come at once.
  onPointerDownCapture: (event: PointerEvent) => {
    if (event.button !== 0) return;
    held.add(editor);
    const stop = new AbortController();
    const end = () => {
      stop.abort();
      held.delete(editor);
      // After the slider has had its last word.
      queueMicrotask(() => editor.settle());
    };
    window.addEventListener('pointerup', end, { signal: stop.signal });
    window.addEventListener('pointercancel', end, { signal: stop.signal });
  },
  onBlur: () => {
    // A press on a slider takes the focus from whatever had it. That ends nothing.
    if (!held.has(editor)) editor.settle();
  },
  onKeyUp: ({ target }: { target: EventTarget }) => {
    if (target instanceof HTMLInputElement && target.type === 'range') editor.settle();
  },
});
