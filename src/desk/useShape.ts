import { useSyncExternalStore } from 'react';
import { useMedia } from '../studio/useMedia.ts';
import { BESIDE, COMPACT, type Shape } from './shell.ts';

export function useShape(): Shape {
  const compact = useMedia(COMPACT);
  const beside = useMedia(BESIDE);
  return !compact ? 'wide' : beside ? 'beside' : 'under';
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
}

/** Size of the window. */
export function useWindow(): { width: number; height: number } {
  const width = useSyncExternalStore(subscribe, () => window.innerWidth);
  const height = useSyncExternalStore(subscribe, () => window.innerHeight);
  return { width, height };
}
