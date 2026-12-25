import { useSyncExternalStore } from 'react';

/** Below this the settings lie under the sheet instead of beside it. The same number is in `desk.css`. */
const NARROW = '(max-width: 899px)';

function subscribe(listener: () => void): () => void {
  const query = window.matchMedia(NARROW);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

/**
 * Where a large popup of the settings opens: beside the panel, so that the
 * other settings stay in sight, or over it where there is no room beside.
 */
export function useBeside(gap: number) {
  const narrow = useSyncExternalStore(subscribe, () => window.matchMedia(NARROW).matches);
  return narrow
    ? ({ side: 'top', align: 'center', sideOffset: 6, collisionPadding: 8 } as const)
    : ({ side: 'left', align: 'start', sideOffset: gap, collisionPadding: 8 } as const);
}
