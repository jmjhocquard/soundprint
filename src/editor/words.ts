import { FIGURES, type FigureId, onlyField } from '../doc/fields.ts';
import { DETAIL_FIELDS, type DetailField, type Doc, type TextObject } from '../doc/types.ts';
import type { Evaluated } from '../scene/evaluate.ts';
import { find, update } from './tree.ts';

/** The words of a text as a person types them, and where they are kept. */
export interface Words {
  value: string;
  /** The detail of the track that the text shows, when it shows nothing else. */
  field: DetailField | null;
}

export function wordsOf(doc: Doc, id: string): Words | null {
  const object = find(doc, id);
  if (object?.kind !== 'text') return null;
  const only = onlyField(object.text);
  const field = DETAIL_FIELDS.find((detail) => detail.id === only)?.id ?? null;
  return { value: field ? (doc.details[field] ?? '') : object.text, field };
}

export function setDetail(doc: Doc, field: DetailField, value: string): Doc {
  if ((doc.details[field] ?? '') === value) return doc;
  const { [field]: _, ...rest } = doc.details;
  return { ...doc, details: value === '' ? rest : { ...rest, [field]: value } };
}

/**
 * Writes the words of a text. A text that shows the title changes the title,
 * so that everything else that shows it says the same.
 */
export function write(doc: Doc, id: string, value: string): Doc {
  const words = wordsOf(doc, id);
  if (!words || words.value === value) return doc;
  if (words.field) return setDetail(doc, words.field, value);
  // The words alone never take a text out of its layout.
  return update(doc, [id], (object) => ({ ...(object as TextObject), text: value }));
}

/** What a text shows: a detail of the track, a figure measured in the sound, or words of its own. */
export type Shows = DetailField | FigureId | 'own';

export function showsOf(text: string): Shows {
  const only = onlyField(text);
  return (
    DETAIL_FIELDS.find(({ id }) => id === only)?.id ??
    FIGURES.find((figure) => figure.text === text.trim())?.id ??
    'own'
  );
}

/** Ties a text to a detail or a figure, or cuts it loose with the words it shows now. */
export function setShows(doc: Doc, { blocks }: Evaluated, id: string, shows: Shows): Doc {
  const object = find(doc, id);
  if (object?.kind !== 'text' || showsOf(object.text) === shows) return doc;
  let text: string = FIGURES.find((figure) => figure.id === shows)?.text ?? `{${shows}}`;
  if (shows === 'own') {
    const field = DETAIL_FIELDS.find((detail) => detail.id === onlyField(object.text))?.id;
    const printed = blocks.get(id)?.lines.map((line) => line.text.trim());
    text = (field ? doc.details[field] : printed?.join(' '))?.trim() || 'Text';
  }
  return update(doc, [id], (now) => ({ ...(now as TextObject), text }));
}
