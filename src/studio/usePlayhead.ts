import { useEffect, useEffectEvent } from 'react';
import type { Player } from './usePlayer.ts';

/**
 * Tells where the playhead is: after every render, for every frame while the
 * sound plays, and when somebody moves it. React does not render for it.
 */
export function usePlayhead(
  { playing, now, onSeek }: Pick<Player, 'playing' | 'now' | 'onSeek'>,
  show: (time: number) => void,
): void {
  const tell = useEffectEvent(() => show(now()));
  // Another sound or passage moves the playhead too.
  useEffect(() => tell());
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function step() {
      tell();
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  useEffect(() => onSeek(() => tell()), [onSeek]);
}
