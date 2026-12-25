import type { Doc, TextObject } from '../doc/types.ts';
import { rebuild, walk } from './tree.ts';

/** What a person likes about their sheet and wants to see in every preset. */
export interface Keeping {
  colours: boolean;
  type: boolean;
}

export const KEEP_NOTHING: Keeping = { colours: false, type: false };

type Face = Pick<TextObject['style'], 'font' | 'italic' | 'axes' | 'features' | 'case'>;

const textsOf = (doc: Doc): TextObject[] =>
  [...walk(doc.objects)].flatMap(({ object }) =>
    object.kind === 'text' && !object.hidden ? [object] : [],
  );

const faceOf = ({ style: { font, italic, axes, features, case: letters } }: TextObject): Face => ({
  ...{ font, italic, axes, features, case: letters },
});

/** The sheet with a preset on it, in the colours or the lettering that it had before. */
export function keeping(before: Doc, after: Doc, { colours, type }: Keeping): Doc {
  let doc = after;
  if (colours) {
    doc = { ...doc, palette: before.palette, ground: before.ground };
  }
  if (!type) return doc;
  const texts = textsOf(before).filter(({ role }) => role);
  const byRole = new Map(texts.map((text) => [text.role, faceOf(text)]));
  // Presets do not all print the same lines. A new one looks like the other small ones.
  const small = texts.find(({ role }) => role !== 'title');
  const other = small && faceOf(small);
  return rebuild(doc, (object) => {
    if (object.kind !== 'text' || !object.role) return object;
    const face = byRole.get(object.role) ?? (object.role === 'title' ? undefined : other);
    return face ? { ...object, style: { ...object.style, ...face } } : object;
  });
}
