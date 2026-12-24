import { same } from '../doc/page.ts';

/** One state of the work, with what led to it. */
interface Entry<T> {
  value: T;
  /** Named for the menu: "Undo move". */
  label: string;
}

/**
 * Undo and redo as plain data. Values are never changed in place, so an entry
 * costs only what differs from the one before.
 */
export interface History<T> {
  past: readonly Entry<T>[];
  now: Entry<T>;
  future: readonly Entry<T>[];
  /** While a gesture goes on, or a slider is held, changes with this name become one step. */
  open: string | null;
}

export const MOST_STEPS_BACK = 200;

export const begin = <T>(value: T): History<T> => ({
  past: [],
  now: { value, label: '' },
  future: [],
  open: null,
});

/**
 * Makes a change. With `gesture`, it replaces the last one of the same name
 * until `settle`, so a drag of a hundred moves is undone at once.
 */
export function commit<T>(
  history: History<T>,
  value: T,
  label: string,
  gesture: string | null = null,
): History<T> {
  const { past, now, open } = history;
  if (value === now.value) return history;
  if (gesture !== null && gesture === open) {
    return { past, now: { value, label }, future: [], open };
  }
  // A click that changed nothing would otherwise cost a step, and what could be redone.
  if (gesture === null && same(value, now.value)) return history;
  return {
    past: [...past, now].slice(-MOST_STEPS_BACK),
    now: { value, label },
    future: [],
    open: gesture,
  };
}

/** Ends a gesture. One that came back to where it began leaves no step. */
export function settle<T>(history: History<T>): History<T> {
  if (history.open === null) return history;
  const before = history.past.at(-1);
  if (before && same(before.value, history.now.value)) {
    return { ...history, past: history.past.slice(0, -1), now: before, open: null };
  }
  return { ...history, open: null };
}

/** Leaves a gesture as if it had never begun, for the Escape key. */
export function abandon<T>(history: History<T>): History<T> {
  const before = history.past.at(-1);
  if (history.open === null || !before) return history;
  return { ...history, past: history.past.slice(0, -1), now: before, open: null };
}

export function undo<T>(history: History<T>): History<T> {
  const { past, now, future } = settle(history);
  const before = past.at(-1);
  if (!before) return settle(history);
  return { past: past.slice(0, -1), now: before, future: [now, ...future], open: null };
}

export function redo<T>(history: History<T>): History<T> {
  const { past, now, future } = settle(history);
  const [next, ...rest] = future;
  if (!next) return settle(history);
  return { past: [...past, now], now: next, future: rest, open: null };
}

/** What undo and redo would take back or bring back. Null when there is nothing. */
export const steps = <T>({ past, now, future }: History<T>) => ({
  undo: past.length > 0 ? now.label : null,
  redo: future[0]?.label ?? null,
});
