import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioImportError, importAudio } from '../audio/import.ts';
import { addSounds, MOST_SHEETS, sheetsOf } from '../editor/series.ts';
import { newId } from '../storage/store.ts';
import { isAudio } from './files.ts';
import type { Keeper } from './keeper.ts';
import { importMessage, missingMessage } from './messages.ts';
import type { Session } from './session.ts';
import { keyOf } from './sources.ts';

export interface TrackReading {
  name: string;
  /** Which one it is, from 1. */
  number: number;
  all: number;
  /** Of this file, 0 to 1. */
  progress: number;
}

/**
 * Measures audio files one after another and adds a sheet for each. Only what
 * was measured stays, never the audio: an album could fill the memory, and the
 * room that the browser gives to documents.
 */
export function useTracks(session: Session, keeper: Keeper) {
  const { editor } = session;
  const [reading, setReading] = useState<TrackReading | null>(null);
  const [troubles, setTroubles] = useState<readonly string[]>([]);
  const running = useRef<AbortController | null>(null);
  const queue = useRef<File[]>([]);
  useEffect(() => () => running.current?.abort(), []);

  const add = async (files: readonly File[]) => {
    if (files.length === 0) return;
    queue.current.push(...files);
    if (running.current) return;
    const stop = new AbortController();
    running.current = stop;
    const { signal } = stop;
    const { id: into } = keeper;
    const gesture = `tracks ${newId()}`;
    const waiting = queue.current;
    const trouble = (text: string) => setTroubles((now) => [...now, text]);
    setTroubles([]);
    let number = 0;
    for (;;) {
      const file = waiting.shift();
      if (!file) break;
      const { name } = file;
      const all = ++number + waiting.length;
      setReading({ name, number, all, progress: 0 });
      if (!isAudio(file)) {
        trouble(`${name} is not a sound.`);
        continue;
      }
      try {
        const onProgress = (progress: number) => {
          if (!signal.aborted) setReading({ name, number, all, progress });
        };
        const { map, missing } = await importAudio(file, { signal, onProgress });
        const id = (await keyOf(file)) ?? `s-${newId()}`;
        // The sheets were meant for the document that was open.
        if (signal.aborted || keeper.id !== into) break;
        const lost = !session.sound(id);
        session.addSound(id, { name, map });
        const sheets = sheetsOf(editor.doc);
        if (sheets.some(({ sound }) => sound.id === id)) {
          if (!lost) trouble(`${name} is in the series already. “Another version” draws it again.`);
          continue;
        }
        if (sheets.length >= MOST_SHEETS) {
          trouble(`A series holds ${MOST_SHEETS} sheets. ${name} was left out.`);
          break;
        }
        if (missing) trouble(missingMessage(name, missing));
        if (map.peak === 0) trouble(`${name} is silent, so there is nothing to draw.`);
        editor.edit('Add tracks', (doc) => addSounds(doc, [{ id, name }]), gesture);
      } catch (error) {
        if (signal.aborted) break;
        const reason = error instanceof AudioImportError ? error.reason : 'unreadable';
        trouble(`${name}: ${importMessage(reason, file.size)}`);
      }
    }
    editor.settle();
    // After a stop, others may be coming in already.
    if (running.current !== stop) return;
    queue.current = [];
    running.current = null;
    setReading(null);
  };

  const cancel = useCallback(() => {
    queue.current = [];
    running.current?.abort();
    running.current = null;
    setReading(null);
  }, []);
  const dismiss = useCallback(() => setTroubles([]), []);
  return { reading, troubles, add, cancel, dismiss };
}
