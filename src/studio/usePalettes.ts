import { useSyncExternalStore } from 'react';
import type { NamedPalette } from '../doc/palettes.ts';
import { readPalettes, writePalettes } from '../editor/palettes.ts';

const KEY = 'soundprint-palettes';
export const MOST_SAVED = 60;

const same = (a: NamedPalette, b: NamedPalette) =>
  a.paper === b.paper && a.inks.join() === b.inks.join();

/** Puts palettes in front of those that are kept. Colours that are there already keep the new name. */
export const withPalettes = (
  kept: readonly NamedPalette[],
  more: readonly NamedPalette[],
): NamedPalette[] => {
  const all: NamedPalette[] = [];
  for (const one of [...more, ...kept]) if (!all.some((own) => same(own, one))) all.push(one);
  return all.slice(0, MOST_SAVED);
};

let now: readonly NamedPalette[] | null = null;
const listeners = new Set<() => void>();

function current(): readonly NamedPalette[] {
  if (!now) {
    try {
      // Read like a file from somewhere else, because anything could be under the key.
      now = readPalettes(localStorage.getItem(KEY) ?? '').slice(0, MOST_SAVED);
    } catch {
      now = [];
    }
  }
  return now;
}

function keep(next: readonly NamedPalette[]): void {
  now = next;
  try {
    localStorage.setItem(KEY, writePalettes(next));
  } catch {
    // They last until the page closes.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The palettes that a person saved. They belong to the person, not to the document. */
export function usePalettes() {
  return {
    saved: useSyncExternalStore(subscribe, current),
    save: (more: readonly NamedPalette[]) => keep(withPalettes(current(), more)),
    forget: (one: NamedPalette) => keep(current().filter((other) => !same(other, one))),
  };
}
