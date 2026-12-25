import { useMedia } from '../studio/useMedia.ts';
import { COMPACT } from './shell.ts';

/**
 * Where a large popup of the settings opens: beside the panel, so that the
 * other settings stay in sight, or over it where there is no room beside.
 */
export function useBeside(gap: number) {
  const compact = useMedia(COMPACT);
  return compact
    ? ({ side: 'top', align: 'center', sideOffset: 6, collisionPadding: 8 } as const)
    : ({ side: 'left', align: 'start', sideOffset: gap, collisionPadding: 8 } as const);
}
