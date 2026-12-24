import { useCallback, useState } from 'react';

interface Timeline<T> {
  past: T[];
  present: T;
  future: T[];
  /** Quick changes to the same thing count as one step. */
  last: { key: string; at: number } | null;
}

const MERGE_MS = 900;
const LIMIT = 200;

export function useHistory<T>(initial: T) {
  const [timeline, setTimeline] = useState<Timeline<T>>({
    past: [],
    present: initial,
    future: [],
    last: null,
  });

  /** `key` names what is changing, so a drag or a typed word undoes in one step. */
  const change = useCallback((update: (current: T) => T, key?: string) => {
    const at = Date.now();
    setTimeline((line) => {
      const present = update(line.present);
      if (present === line.present) return line;
      const merges = key !== undefined && line.last?.key === key && at - line.last.at < MERGE_MS;
      return {
        past: merges ? line.past : [...line.past.slice(-LIMIT), line.present],
        present,
        future: [],
        last: key === undefined ? null : { key, at },
      };
    });
  }, []);

  const undo = useCallback(() => {
    setTimeline((line) => {
      const present = line.past.at(-1);
      if (present === undefined) return line;
      return {
        past: line.past.slice(0, -1),
        present,
        future: [line.present, ...line.future],
        last: null,
      };
    });
  }, []);

  const redo = useCallback(() => {
    setTimeline((line) => {
      const [present, ...future] = line.future;
      if (present === undefined) return line;
      return { past: [...line.past, line.present], present, future, last: null };
    });
  }, []);

  /** A new starting point. What came before belonged to something else. */
  const restart = useCallback((update: (current: T) => T) => {
    setTimeline((line) => ({ past: [], present: update(line.present), future: [], last: null }));
  }, []);

  return {
    value: timeline.present,
    change,
    restart,
    undo,
    redo,
    canUndo: timeline.past.length > 0,
    canRedo: timeline.future.length > 0,
  };
}
