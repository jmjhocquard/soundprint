import { type CSSProperties, useEffect, useRef, useState } from 'react';
import type { Doc } from '../doc/types.ts';
import { drawScene } from '../output/canvas.ts';
import type { Session } from './session.ts';

interface SheetSampleProps {
  session: Session;
  /** Drawn again whenever this is another one. */
  doc: Doc;
  className: string;
  /** Draws it again when this changes, as when something that was missing has come. */
  again?: unknown;
}

/**
 * The room that pictures of this sheet take in a list: its own shape, as far
 * as very long ones leave something to see.
 */
export const shapeOf = ({ page }: Doc) =>
  ({ '--shape': Math.min(1.6, Math.max(0.62, page.width / page.height)) }) as CSSProperties;

/** A small picture of a whole sheet. It is drawn when it comes into sight. */
export function SheetSample({ session, doc, className, again }: SheetSampleProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'waiting' | 'drawn' | 'failed'>('waiting');
  const { width, height } = doc.page;
  const { paper, inks } = doc.palette;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` is there to run it once more.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let stop = new AbortController();
    const draw = async ({ signal }: AbortController) => {
      const shown = await session.sample(doc, signal);
      const context = element.getContext('2d');
      if (signal.aborted) return;
      if (!shown || !context) return setState('failed');
      const room = element.getBoundingClientRect().width || 80;
      const scale = (room * Math.min(3, window.devicePixelRatio || 1)) / doc.page.width;
      element.width = Math.round(doc.page.width * scale);
      element.height = Math.round(doc.page.height * scale);
      drawScene(context, shown.scene, [scale, 0, 0, scale, 0, 0], {
        ground: true,
        pictures: session.pictures.get,
      });
      setState('drawn');
      watch.disconnect();
    };
    const watch = new IntersectionObserver(
      (entries) => {
        // One that has left before its turn makes room for those in sight.
        stop.abort();
        if (!entries.at(-1)?.isIntersecting) return;
        stop = new AbortController();
        const { signal } = stop;
        draw(stop).catch(() => !signal.aborted && setState('failed'));
      },
      { rootMargin: '120px' },
    );
    watch.observe(element);
    return () => {
      watch.disconnect();
      stop.abort();
    };
  }, [session, doc, again]);
  return (
    <canvas
      ref={canvas}
      className={className}
      data-state={state}
      style={
        {
          aspectRatio: `${width} / ${height}`,
          '--ratio': width / height,
          '--paper': paper,
          '--print': inks[0],
        } as CSSProperties
      }
    />
  );
}
