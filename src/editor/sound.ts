import { SHORTEST_PASSAGE } from '../art/passage.ts';
import { DEMOS } from '../audio/demos.ts';
import type { Details, Doc } from '../doc/types.ts';
import { titleFromFile } from '../studio/messages.ts';
import { setDetail } from './words.ts';

/** `01 `, `03_` or `7. ` before the name of a track, but not the number in `99 Luftballons`. */
const TRACK = /^(?:\d{1,2}[-.])?(?:0\d{1,2}[\s._-]+|\d{1,3}(?:\s*[.)]\s+|\s+[-\u2013]\s+))(?=\S)/;

/** Words that come with a sound, until somebody writes their own. */
export function wordsOf(sound: Doc['sound']): Pick<Details, 'title' | 'artist'> {
  if (!sound) return {};
  const demo = DEMOS.find(({ id }) => id === sound.id);
  if (demo) return { title: demo.title, artist: 'Soundprint demo' };
  const title = titleFromFile(sound.name);
  return { title: title.replace(TRACK, '') };
}

/** Draws the document from another sound, and from all of it. */
export function setSound(doc: Doc, sound: { id: string; name: string }): Doc {
  if (doc.sound?.id === sound.id) return doc;
  const [before, after] = [wordsOf(doc.sound), wordsOf(sound)];
  let next: Doc = { ...doc, sound, range: { from: 0, to: 1 } };
  if (doc.name === (before.title ?? '')) next = { ...next, name: after.title ?? '' };
  for (const key of ['title', 'artist'] as const) {
    if ((doc.details[key] ?? '') === (before[key] ?? '')) {
      next = setDetail(next, key, after[key] ?? '');
    }
  }
  return next;
}

export function setRange(doc: Doc, from: number, to: number): Doc {
  const start = Math.min(1 - SHORTEST_PASSAGE, Math.max(0, from));
  return {
    ...doc,
    range: { from: start, to: Math.min(1, Math.max(start + SHORTEST_PASSAGE, to)) },
  };
}
