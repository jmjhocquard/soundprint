import { useEffect, useEffectEvent, useRef } from 'react';
import * as act from '../editor/actions.ts';
import type { Editor } from '../editor/editor.ts';
import { isHeld, remove } from '../editor/tree.ts';
import { type Command, written } from './commands.ts';
import { focusOf } from './keys.ts';
import { isPicture } from './pictures.ts';

interface ClipboardHost {
  editor: Editor;
  /** While the sheet is only shown, nothing can be put on it. */
  previewing(): boolean;
  /** Words that were copied elsewhere. */
  onWords(text: string): void;
  onPicture(file: File): void;
  /** Told when the browser keeps the clipboard to itself. */
  onRefused(why: string): void;
}

/**
 * Copies objects as text, so that they can go from one document or window to
 * another. Gives what a menu needs to do the same as the keys.
 */
export function useClipboard(host: ClipboardHost): readonly Command[] {
  const { editor } = host;
  /** How often the same copy was pasted, so that copies do not lie on each other. */
  const last = useRef({ text: '', times: 0 });

  const take = (cut: boolean): string => {
    const { doc, shown, view } = editor;
    // What cannot be taken away is not copied either, or it would be there twice.
    const free = view.selection.filter((id) => !isHeld(doc, id));
    const text = act.toClipboard(doc, shown, cut ? free : view.selection);
    last.current = { text, times: cut ? 0 : 1 };
    if (cut) editor.edit('Cut', (now) => remove(now, free));
    return text;
  };

  const put = (text: string) => {
    const { doc } = editor;
    const times = last.current.text === text ? last.current.times : 0;
    const step = Math.min(doc.page.width, doc.page.height) * 0.025;
    const pasted = act.fromClipboard(doc, text, step * times);
    if (!pasted) return host.onWords(text);
    last.current = { text, times: times + 1 };
    editor.put('Paste', pasted);
  };

  const onTake = useEffectEvent((event: ClipboardEvent, cut: boolean) => {
    // Somebody who has marked words on the page wants those.
    if (focusOf(event.target) === 'typing' || !document.getSelection()?.isCollapsed) return;
    const { doc, selection } = editor.view;
    if (selection.length === 0 || !event.clipboardData) return;
    if (cut && (host.previewing() || selection.every((id) => isHeld(doc, id)))) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', take(cut));
  });

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    if (focusOf(event.target) === 'typing' || host.previewing()) return;
    const text = event.clipboardData?.getData('text/plain') ?? '';
    const picture = [...(event.clipboardData?.files ?? [])].find(isPicture);
    if (!text.trim() && !picture) return;
    event.preventDefault();
    if (text.trim()) put(text);
    else if (picture) host.onPicture(picture);
  });

  useEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;
    window.addEventListener('copy', (event) => onTake(event, false), { signal });
    window.addEventListener('cut', (event) => onTake(event, true), { signal });
    window.addEventListener('paste', (event) => onPaste(event), { signal });
    return () => stop.abort();
  }, []);

  const write = (cut: boolean) => {
    const text = take(cut);
    navigator.clipboard.writeText(text).catch(() =>
      // It is remembered here as well.
      host.onRefused('The browser keeps its clipboard closed. Paste works in this window only.'),
    );
  };
  const read = async () => {
    const found = await readClipboard();
    if (typeof found === 'string' && found.trim()) put(found);
    else if (found instanceof File) host.onPicture(found);
    else if (last.current.text) put(last.current.text);
    else
      host.onRefused(`There is nothing to paste, or the browser wants ${written('Mod+V')} for it.`);
  };
  const some = () => editor.view.selection.length > 0;
  return [
    {
      ...{ id: 'cut', name: 'Cut', keys: 'Mod+X' },
      can: ({ view: { doc, selection } }) => selection.some((id) => !isHeld(doc, id)),
      run: () => write(true),
    },
    { ...{ id: 'copy', name: 'Copy', keys: 'Mod+C', can: some }, run: () => write(false) },
    { ...{ id: 'paste', name: 'Paste', keys: 'Mod+V' }, run: () => void read() },
  ];
}

/** Words or a picture. Null when there is neither, or a person or the browser says no. */
async function readClipboard(): Promise<string | File | null> {
  try {
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes('text/plain')) return await (await item.getType('text/plain')).text();
      const type = item.types.find((one) => one.startsWith('image/'));
      if (type) return new File([await item.getType(type)], 'Picture', { type });
    }
  } catch {
    // Said by whoever asked.
  }
  return null;
}
