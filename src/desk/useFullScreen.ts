import { useEffect, useEffectEvent } from 'react';

/** Phones of Apple can show only films this way. */
export const canFill = (): boolean =>
  typeof document !== 'undefined' && document.fullscreenEnabled === true;

/** Fills the screen with the page. Resolves to false when the browser does not let it. */
export async function fillScreen(): Promise<boolean> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    return true;
  } catch {
    return false;
  }
}

export function leaveScreen(): void {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

/** Tells when the screen is given back. Browsers do that by themselves on Escape. */
export function useScreenLeft(onLeft: () => void): void {
  const left = useEffectEvent(onLeft);
  useEffect(() => {
    const listener = () => {
      if (!document.fullscreenElement) left();
    };
    document.addEventListener('fullscreenchange', listener);
    return () => document.removeEventListener('fullscreenchange', listener);
  }, []);
}
