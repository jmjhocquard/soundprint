import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import type { Editor } from '../editor/editor.ts';
import { focusOf } from './keys.ts';
import { momentOf, spoken } from './spoken.ts';

/** Long enough that a row of steps, or a drag, is said once. */
const PAUSE = 500;

/** The words for a status line that is only read out, and a way to add some. */
export function useSpoken(editor: Editor, length: (millimetres: number) => string) {
  const [text, setText] = useState('');
  // The same words again are only read again when the line has changed.
  const say = useCallback(
    (words: string) => setText((now) => (now === words ? `${words}\u00a0` : words)),
    [],
  );
  const written = useEffectEvent(length);
  useEffect(() => {
    let before = momentOf(editor);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = editor.subscribe(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const now = momentOf(editor);
        const { activeElement: focus } = document;
        const words = spoken(before, now, editor.view, (mm) => written(mm), {
          steps: focusOf(focus) === 'sheet',
          selection: !focus?.closest('.layers'),
        });
        before = now;
        if (words) say(words);
      }, PAUSE);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [editor, say]);
  return [text, say] as const;
}
