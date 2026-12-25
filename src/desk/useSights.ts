import { useEffect, useState } from 'react';
import type { SnapTo } from '../editor/snap.ts';

/** What somebody sees while they work. It belongs to the person, not to the document. */
export interface Sights {
  rulers: boolean;
  /** Margins, grid and guides. */
  guides: boolean;
  snap: boolean;
  snapTo: SnapTo;
}

const START: Sights = {
  ...{ rulers: false, guides: true, snap: true },
  snapTo: { sheet: true, guides: true, grid: true, objects: true },
};
const KEY = 'soundprint-sights';

/** Anything could be stored under the key, so only what is a yes or a no is taken. */
export function readSights(text: string | null): Sights {
  let raw: unknown;
  try {
    raw = JSON.parse(text ?? '');
  } catch {
    return START;
  }
  const taken = <T extends object>(start: T, from: unknown): T => {
    const given = (typeof from === 'object' && from !== null ? from : {}) as Record<
      string,
      unknown
    >;
    return Object.fromEntries(
      Object.entries(start).map(([key, value]) => [
        key,
        typeof value === 'object'
          ? taken(value, given[key])
          : typeof given[key] === 'boolean'
            ? given[key]
            : value,
      ]),
    ) as T;
  };
  return taken(START, raw);
}

const stored = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export function useSights() {
  const [sights, setSights] = useState(() => readSights(stored()));
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(sights));
    } catch {
      // A browser that stores nothing starts with the same view every time.
    }
  }, [sights]);
  /** What a drag lines up with. Guides that are not shown attract nothing. */
  const { guides, snap, snapTo } = sights;
  const seen: SnapTo | null = snap
    ? { ...snapTo, guides: snapTo.guides && guides, grid: snapTo.grid && guides }
    : null;
  return { sights, setSights, snapTo: seen };
}
