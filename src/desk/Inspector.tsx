import type { PointerEvent } from 'react';
import type { Editor, View } from '../editor/editor.ts';
import { nameOf } from '../editor/names.ts';
import { find } from '../editor/tree.ts';
import { InfoLine } from '../studio/InfoLine.tsx';
import { Mixing, Position } from './panels/Position.tsx';

interface InspectorProps {
  editor: Editor;
  view: View;
}

/** The settings of whatever is selected, or of the sheet when nothing is. */
export function Inspector({ editor, view }: InspectorProps) {
  const { doc, shown, selection } = view;
  const objects = selection.flatMap((id) => find(doc, id) ?? []);
  const [only] = objects;
  const title =
    objects.length > 1
      ? `${objects.length} objects`
      : only
        ? nameOf(doc, shown, only)
        : doc.name || 'Sheet';

  /** Everything a held slider did is one step. The pointer can be let go anywhere. */
  const hold = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const stop = new AbortController();
    const end = () => {
      stop.abort();
      // After the slider has had its last word.
      queueMicrotask(() => editor.settle());
    };
    window.addEventListener('pointerup', end, { signal: stop.signal });
    window.addEventListener('pointercancel', end, { signal: stop.signal });
  };
  return (
    <aside
      className="desk-inspector"
      aria-label="Settings"
      onPointerDown={hold}
      onBlur={() => editor.settle()}
      onKeyUp={({ target }) => {
        if (target instanceof HTMLInputElement && target.type === 'range') editor.settle();
      }}
    >
      <h2 className="inspector-title" title={title}>
        {title}
      </h2>
      <div className="inspector-body">
        {objects.length > 0 && (
          // Another object starts with fields of its own, not with a number half typed for the last one.
          <div key={selection.join(' ')}>
            <Position {...{ editor, view }} />
            <Mixing {...{ editor, view }} />
          </div>
        )}
      </div>
      <InfoLine />
    </aside>
  );
}
