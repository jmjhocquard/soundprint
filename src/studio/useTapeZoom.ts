import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const MOST = 8;

/** The part of the whole sound that is in sight, from 0 to 1. */
export interface Sight {
  from: number;
  to: number;
}

/**
 * Makes the tape longer than its window, which then scrolls. Everything on it
 * keeps its own arithmetic. Only the picture of the sound is told what is in
 * sight, because a canvas that long would be too large for some browsers.
 */
export function useTapeZoom(
  frame: RefObject<HTMLElement | null>,
  tape: RefObject<HTMLElement | null>,
  /** The width of the whole tape. */
  width: number,
  now: () => number,
  /** Folded, it shows the whole sound. Its length comes back when it is unfolded. */
  folded: boolean,
) {
  const [chosen, setZoom] = useState(1);
  const zoom = folded ? 1 : chosen;
  const [sight, setSight] = useState<Sight>({ from: 0, to: 1 });
  /** What stays where it is while the length changes: a time, and its place in the window. */
  const held = useRef<{ time: number; at: number } | null>(null);

  const look = useCallback(() => {
    const [outer, inner] = [
      frame.current?.getBoundingClientRect(),
      tape.current?.getBoundingClientRect(),
    ];
    if (!outer || !inner || inner.width === 0) return;
    const share = (x: number) => Math.min(1, Math.max(0, (x - inner.left) / inner.width));
    const next =
      zoom === 1 ? { from: 0, to: 1 } : { from: share(outer.left), to: share(outer.right) };
    setSight((last) => (last.from === next.from && last.to === next.to ? last : next));
  }, [frame, tape, zoom]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: another width puts something else in sight
  useLayoutEffect(() => {
    const [window_, inner] = [frame.current, tape.current];
    if (held.current && window_ && inner) {
      const { time, at } = held.current;
      const { left, width: long } = inner.getBoundingClientRect();
      window_.scrollLeft += left + time * long - (window_.getBoundingClientRect().left + at);
      held.current = null;
    }
    look();
  }, [look, width]);

  const zoomTo = useCallback(
    (next: number, x?: number) => {
      const [window_, inner] = [frame.current, tape.current];
      const zoomed = Math.min(MOST, Math.max(1, next));
      if (folded || !window_ || !inner || zoomed === zoom) return;
      const [outer, long] = [window_.getBoundingClientRect(), inner.getBoundingClientRect()];
      if (x !== undefined) {
        held.current = { time: (x - long.left) / long.width, at: x - outer.left };
      } else {
        // Around the playhead, which goes to the middle if it was out of sight.
        const place = long.left + now() * long.width - outer.left;
        const seen = place >= 0 && place <= outer.width;
        held.current = { time: now(), at: seen ? place : outer.width / 2 };
      }
      setZoom(zoomed);
    },
    [frame, tape, zoom, now, folded],
  );

  // Ctrl and the wheel, which is also what two fingers on a touchpad send.
  useEffect(() => {
    const window_ = frame.current;
    if (!window_) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomTo(zoom * 2 ** (-event.deltaY / 200), event.clientX);
    };
    window_.addEventListener('wheel', wheel, { passive: false });
    return () => window_.removeEventListener('wheel', wheel);
  }, [frame, zoom, zoomTo]);

  /** Turns the page when the playhead runs out of the window. One who looked elsewhere is left alone. */
  const last = useRef(0);
  const follow = useCallback(
    (x: number) => {
      const window_ = frame.current;
      if (!window_ || zoom === 1) return;
      const { scrollLeft, clientWidth } = window_;
      const inSight = (at: number) => at >= scrollLeft && at <= scrollLeft + clientWidth;
      if (inSight(last.current) && !inSight(x)) window_.scrollLeft = x - clientWidth * 0.05;
      last.current = x;
    },
    [frame, zoom],
  );

  return {
    ...{ zoom, sight, look, follow },
    closer: () => zoomTo(2 ** (Math.floor(Math.log2(zoom) + 0.01) + 1)),
    wider: () => zoomTo(2 ** (Math.ceil(Math.log2(zoom) - 0.01) - 1)),
    atMost: zoom >= MOST,
  };
}
