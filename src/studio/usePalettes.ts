import { useSyncExternalStore } from 'react';
import type { NamedPalette } from '../doc/palettes.ts';
import { readPalettes, writePalettes } from '../editor/palettes.ts';

const KEY = 'soundprint-palettes';
export const MOST_SAVED = 60;

/** A document can hold its colours in capitals. Those that are kept are in small letters. */
const keyOf = ({ paper, inks }: NamedPalette) => [paper, ...inks].join().toLowerCase();
const same = (a: NamedPalette, b: NamedPalette) => keyOf(a) === keyOf(b);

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
/** Whether the browser took the last ones. */
let lasting = true;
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

/** Another window may have kept or removed some since they were read. */
function latest(): readonly NamedPalette[] {
  if (lasting) now = null;
  return current();
}

function keep(next: readonly NamedPalette[]): void {
  now = next;
  try {
    localStorage.setItem(KEY, writePalettes(next));
    lasting = true;
  } catch {
    // They last until the page closes.
    lasting = false;
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  const elsewhere = ({ key }: StorageEvent) => {
    if (key !== KEY && key !== null) return;
    latest();
    listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', elsewhere);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', elsewhere);
  };
};

/** The palettes that a person saved. They belong to the person, not to the document. */
export function usePalettes() {
  return {
    saved: useSyncExternalStore(subscribe, current),
    /** Says how many did not fit, and whether they will be there after the page is closed. */
    save: (more: readonly NamedPalette[]): { left: number; lasting: boolean } => {
      const { all, left } = withPalettes(latest(), more);
      keep(all);
      return { left, lasting };
    },
    forget: (one: NamedPalette) => keep(latest().filter((other) => !same(other, one))),
  };
}
