import { useEffect, useEffectEvent, useRef } from 'react';
import * as act from '../editor/actions.ts';
import type { Editor } from '../editor/editor.ts';
import { isHeld, remove } from '../editor/tree.ts';
import { focusOf } from './keys.ts';
import { isPicture } from './pictures.ts';

/** Copies objects as text, so that they can go from one document or window to another. */
export function useClipboard(
  editor: Editor,
  onWords: (text: string) => void,
  onPicture: (file: File) => void,
): void {
  /** How often the same copy was pasted, so that copies do not lie on each other. */
  const last = useRef({ text: '', times: 0 });

  const take = useEffectEvent((event: ClipboardEvent, cut: boolean) => {
    const { doc, shown, view } = editor;
    // Somebody who has marked words on the page wants those.
    if (focusOf(event.target) === 'typing' || !document.getSelection()?.isCollapsed) return;
    const { selection } = view;
    if (selection.length === 0 || !event.clipboardData) return;
    event.preventDefault();
    const text = act.toClipboard(doc, shown, selection);
    event.clipboardData.setData('text/plain', text);
    last.current = { text, times: cut ? 0 : 1 };
    const free = selection.filter((id) => !isHeld(doc, id));
    if (cut) editor.edit('Cut', (now) => remove(now, free));
  });

  const paste = useEffectEvent((event: ClipboardEvent) => {
    if (focusOf(event.target) === 'typing') return;
    const text = event.clipboardData?.getData('text/plain') ?? '';
    const picture = [...(event.clipboardData?.files ?? [])].find(isPicture);
    if (picture && !text.trim()) {
      event.preventDefault();
      return onPicture(picture);
    }
    if (!text.trim()) return;
    event.preventDefault();
    const { doc } = editor;
    const times = last.current.text === text ? last.current.times : 0;
    const step = Math.min(doc.page.width, doc.page.height) * 0.025;
    const pasted = act.fromClipboard(doc, text, step * times);
    if (!pasted) return onWords(text);
    last.current = { text, times: times + 1 };
    editor.put('Paste', pasted);
  });

  useEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;
    window.addEventListener('copy', (event) => take(event, false), { signal });
    window.addEventListener('cut', (event) => take(event, true), { signal });
    window.addEventListener('paste', (event) => paste(event), { signal });
    return () => stop.abort();
  }, []);
}
