import { useEffect, useState } from 'react';
import type { SnapTo } from '../editor/snap.ts';
import { BOUNDS, DOCKED, type Docked, SIZES, type Side, type Sizes } from './shell.ts';
import { HEARING, type Hearing } from './usePlayer.ts';

/** What somebody sees while they work. It belongs to the person, not to the document. */
export interface Sights {
  rulers: boolean;
  /** Margins, grid and guides. */
  guides: boolean;
  snap: boolean;
  snapTo: SnapTo;
  /** Whether the panels beside the sheet are open, where there is room for both. */
  layers: boolean;
  settings: boolean;
  /** What the panel on the left shows. */
  side: Side;
  sizes: Sizes;
  /** Whether the artwork goes along while the sound plays. */
  moves: boolean;
  /** How the sound is played. */
  hearing: Hearing;
  /** Whether single letters are shortcuts. */
  singles: boolean;
  /** The one panel that is open on a small screen. Null until somebody has chosen. */
  dock: Docked | 'none' | null;
}

const START: Sights = {
  ...{ rulers: false, guides: true, snap: true },
  snapTo: { sheet: true, guides: true, grid: true, objects: true },
  ...{ layers: true, settings: true, moves: true, singles: true, sizes: SIZES, dock: null },
  side: 'presets',
  hearing: HEARING,
};
const KEY = 'soundprint-sights';

const isObject = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === 'object' && raw !== null;

/** What is on and off in `start`, as `from` has it. */
const taken = <T extends object>(start: T, from: unknown): T => {
  const given = isObject(from) ? from : {};
  return Object.fromEntries(
    Object.entries(start).map(([key, value]) => [
      key,
      typeof value === 'boolean' && typeof given[key] === 'boolean' ? given[key] : value,
    ]),
  ) as T;
};

/** Anything could be stored under the key, so only what makes sense is taken. */
export function readSights(text: string | null): Sights {
  let raw: unknown;
  try {
    raw = JSON.parse(text ?? '');
  } catch {
    return START;
  }
  if (!isObject(raw)) return START;
  const sizes = isObject(raw.sizes) ? raw.sizes : {};
  const { dock } = raw;
  const { volume } = isObject(raw.hearing) ? raw.hearing : {};
  const loud = typeof volume === 'number' && volume >= 0 && volume <= 1 ? volume : HEARING.volume;
  return {
    ...taken(START, raw),
    snapTo: taken(START.snapTo, raw.snapTo),
    hearing: { ...taken(HEARING, raw.hearing), volume: loud },
    sizes: Object.fromEntries(
      Object.entries(BOUNDS).map(([key, [min, max]]) => {
        const size = sizes[key];
        const sound = typeof size === 'number' && size >= min && size <= max;
        return [key, sound ? size : SIZES[key as keyof Sizes]];
      }),
    ) as unknown as Sizes,
    side: raw.side === 'layers' ? 'layers' : 'presets',
    dock: dock === 'none' || DOCKED.includes(dock as Docked) ? (dock as Sights['dock']) : null,
  };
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
