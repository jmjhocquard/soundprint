import { useEffect } from 'react';
import type { Player } from '../studio/usePlayer.ts';
import type { StageHandle } from './Stage.tsx';
import type { Session } from './session.ts';

/**
 * While the sound plays, shows the sheet as it is at each moment. A slow drawing
 * leaves moments out. It never falls behind the sound.
 */
export function useMotion(
  on: boolean,
  session: Session,
  { now }: Player,
  stage: React.RefObject<StageHandle | null>,
): void {
  useEffect(() => {
    if (!on) return;
    const { editor } = session;
    const stop = new AbortController();
    const { signal } = stop;
    const run = async () => {
      while (!signal.aborted) {
        const { doc } = editor;
        const { from, to } = doc.range;
        const shown = await session.momentOf(doc, (now() - from) / (to - from), signal);
        if (signal.aborted) return;
        // Something is still on its way, such as a font. The sheet itself waits for it too.
        stage.current?.show(shown?.scene ?? null);
        await new Promise((next) => requestAnimationFrame(next));
      }
    };
    void run();
    const handle = stage.current;
    return () => {
      stop.abort();
      handle?.show(null);
    };
  }, [on, session, now, stage]);
}
