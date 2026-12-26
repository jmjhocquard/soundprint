import { useSyncExternalStore } from 'react';
import type { NamedPalette } from '../doc/palettes.ts';
import { readPalettes, writePalettes } from '../editor/palettes.ts';

const KEY = 'soundprint-palettes';
export const MOST_SAVED = 60;

const same = (a: NamedPalette, b: NamedPalette) =>
  a.paper === b.paper && a.inks.join() === b.inks.join();

/**
 * Puts palettes in front of those that are kept. Colours that are there already
 * keep the new name. Nothing that is kept makes room: new ones are left out.
 */
export function withPalettes(
  kept: readonly NamedPalette[],
  more: readonly NamedPalette[],
): { all: NamedPalette[]; left: number } {
  const fresh: NamedPalette[] = [];
  for (const one of more) if (!fresh.some((own) => same(own, one))) fresh.push(one);
  const rest = kept.filter((one) => !fresh.some((own) => same(own, one)));
  let room = MOST_SAVED - kept.length;
  const fitting = fresh.filter((one) => kept.some((own) => same(own, one)) || room-- > 0);
  return { all: [...fitting, ...rest], left: fresh.length - fitting.length };
}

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
    /** Says how many did not fit. */
    save: (more: readonly NamedPalette[]): number => {
      const { all, left } = withPalettes(current(), more);
      keep(all);
      return left;
    },
    forget: (one: NamedPalette) => keep(current().filter((other) => !same(other, one))),
  };
}
