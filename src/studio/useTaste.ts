import { useSyncExternalStore } from 'react';
import type { Taste } from '../fonts/collections.ts';

const KEY = 'soundprint-fonts';
const NONE: Taste = { liked: [], recent: [] };
/** More than these would not be the last ones any more. */
const MOST_RECENT = 24;
const MOST_LIKED = 1000;

/** Anything could be stored under the key, so only lists of short names are taken. */
export function readTaste(text: string | null): Taste {
  try {
    const raw = JSON.parse(text ?? '') as Record<string, unknown> | null;
    const names = (value: unknown, most: number) =>
      Array.isArray(value)
        ? [...new Set(value.filter((id) => typeof id === 'string' && id.length < 200))].slice(
            0,
            most,
          )
        : [];
    return { liked: names(raw?.liked, MOST_LIKED), recent: names(raw?.recent, MOST_RECENT) };
  } catch {
    return NONE;
  }
}

export const withUsed = (taste: Taste, id: string): Taste => ({
  ...taste,
  recent: [id, ...taste.recent.filter((other) => other !== id)].slice(0, MOST_RECENT),
});
export const withLiked = (taste: Taste, id: string, on: boolean): Taste => ({
  ...taste,
  liked: [...taste.liked.filter((other) => other !== id), ...(on ? [id] : [])],
});

let now: Taste | null = null;
const listeners = new Set<() => void>();

function current(): Taste {
  if (!now) {
    try {
      now = readTaste(localStorage.getItem(KEY));
    } catch {
      // A browser can forbid storage. Then this lasts as long as the page.
      now = NONE;
    }
  }
  return now;
}

function keep(next: Taste): void {
  now = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // It still counts until the page closes.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const noteUsed = (id: string): void => keep(withUsed(current(), id));

/** The fonts that a person marked, and those they used last. They belong to the person, not to the document. */
export function useTaste() {
  const taste = useSyncExternalStore(subscribe, current);
  return { taste, like: (id: string, on: boolean) => keep(withLiked(current(), id, on)) };
}
