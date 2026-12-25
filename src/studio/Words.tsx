import { type CSSProperties, useEffect, useEffectEvent, useId, useRef } from 'react';
import { LIMITS } from '../doc/read.ts';
import { DETAIL_FIELDS } from '../doc/types.ts';
import * as act from '../editor/actions.ts';
import type { Editor, View } from '../editor/editor.ts';
import { remove } from '../editor/tree.ts';
import { wordsOf, write } from '../editor/words.ts';
import type { Camera, Size } from './camera.ts';
import { onStage } from './Overlay.tsx';

interface WordsProps {
  id: string;
  editor: Editor;
  view: View;
  camera: Camera;
  size: Size;
  onDone(): void;
}

const AWAY = 10;

/** A field beside a text on the sheet. The sheet itself shows the words as they will print. */
export function Words({ id, editor, view, camera, size, onDone }: WordsProps) {
  const label = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const words = wordsOf(view.doc, id);
  const gesture = `words ${id}`;

  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);

  const finish = useEffectEvent(() => {
    const now = wordsOf(editor.doc, id);
    // A text without words cannot be found again on the sheet.
    if (now && !now.field && now.value.trim() === '') {
      editor.edit('Delete', (doc) => remove(doc, [id]), gesture);
    }
    editor.settle();
  });
  useEffect(() => () => finish(), []);

  if (!words) return null;
  const place = act.boxOf(view.doc, view.shown, [id]);
  const lines = Math.min(6, Math.max(1, words.value.split('\n').length));
  return (
    <div className="words" data-over style={beside(place && onStage(place, camera), size, lines)}>
      <label id={label} htmlFor={`${label}-field`}>
        {DETAIL_FIELDS.find((detail) => detail.id === words.field)?.name ?? 'Words'}
      </label>
      <textarea
        ref={field}
        id={`${label}-field`}
        rows={lines}
        maxLength={LIMITS.text}
        value={words.value}
        spellCheck={false}
        onChange={({ target }) =>
          editor.edit('Edit words', (doc) => write(doc, id, target.value), gesture)
        }
        onBlur={onDone}
        onKeyDown={(event) => {
          // An input method uses the same keys to choose characters.
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey)))
            onDone();
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
      />
    </div>
  );
}

/** Under the text if there is room, above it if not, and always inside the stage. */
function beside(
  box: { left: number; top: number; right: number; bottom: number } | null,
  size: Size,
  lines: number,
): CSSProperties {
  const width = Math.min(size.width - AWAY * 2, 320);
  const height = lines * 20 + 42;
  const { left, top, bottom } = box ?? { left: size.width / 2, top: 0, bottom: size.height / 2 };
  const under = bottom + AWAY;
  const over = top - height - AWAY;
  let y = under;
  if (under + height > size.height - AWAY) y = over >= AWAY ? over : size.height - height - AWAY;
  const x = Math.max(AWAY, Math.min(size.width - width - AWAY, left));
  return { left: x, top: Math.max(AWAY, y), width };
}
