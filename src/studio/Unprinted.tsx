import type { View } from '../editor/editor.ts';

interface UnprintedProps {
  view: View;
  /** Of one object. Of the whole sheet by default. */
  id?: string;
}

/** Says which characters come out as boxes, because no font of the studio has them. */
export function Unprinted({ view, id }: UnprintedProps) {
  const found = new Set(
    view.shown.notices.flatMap((notice) =>
      notice.kind === 'characters' && (!id || notice.id === id) ? [...notice.detail] : [],
    ),
  );
  if (found.size === 0) return null;
  const some = [...found].slice(0, 12).join(' ');
  return (
    <p className="quiet unprinted">
      No font here has {some}
      {found.size > 12 && ' and others'}. {found.size > 1 ? 'Boxes are' : 'A box is'} printed
      instead.
    </p>
  );
}
