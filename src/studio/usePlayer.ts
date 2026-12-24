import { useCallback, useEffect, useRef, useState } from 'react';
import type { Range } from '../art/passage.ts';

export interface Player {
  playing: boolean;
  /** Set when someone asked to hear a file that the browser can measure but not play. */
  failed: boolean;
  toggle(): void;
  /** Share of the whole sound, 0 to 1. */
  seek(time: number): void;
  now(): number;
}

const RETRY_MS = [200, 800] as const;

/** Plays the passage in a loop until stopped. */
export function usePlayer(url: string | null, duration: number, range: Range): Player {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const bounds = useRef(range);
  bounds.current = range;
  const position = useRef(range.from);
  /** Play was pressed and nothing has stopped it since. Loading may still be under way. */
  const wanted = useRef(false);
  const retries = useRef(0);

  useEffect(() => {
    if (!url) return;
    const element = new Audio();
    element.preload = 'auto';
    element.src = url;
    audio.current = element;
    position.current = bounds.current.from;
    setFailed(false);
    const listeners = new AbortController();
    const { signal } = listeners;
    element.addEventListener(
      'pause',
      () => {
        // Headset buttons and media keys pause too, and that should hold.
        if (!element.ended && !element.error) wanted.current = false;
        setPlaying(false);
      },
      { signal },
    );
    element.addEventListener('playing', () => setPlaying(true), { signal });
    // A media engine can refuse its first file while it is still starting up.
    retries.current = 0;
    let timer = 0;
    element.addEventListener(
      'error',
      () => {
        if (retries.current < RETRY_MS.length) {
          timer = window.setTimeout(() => element.load(), RETRY_MS[retries.current]);
          retries.current++;
        } else if (wanted.current) {
          // Until someone presses play, there is nothing to report.
          wanted.current = false;
          setFailed(true);
        }
      },
      { signal },
    );
    element.addEventListener(
      'loadedmetadata',
      () => {
        setFailed(false);
        // Loading again starts from zero, and so does a seek made before there was anything to seek in.
        element.currentTime = position.current * duration;
      },
      { signal },
    );
    element.addEventListener(
      'canplay',
      () => {
        if (wanted.current && element.paused) void element.play().catch(() => {});
      },
      { signal },
    );
    element.addEventListener(
      'ended',
      () => {
        element.currentTime = bounds.current.from * duration;
        void element.play().catch(() => {});
      },
      { signal },
    );
    return () => {
      listeners.abort();
      clearTimeout(timer);
      element.pause();
      element.removeAttribute('src');
      element.load();
      audio.current = null;
      wanted.current = false;
      setPlaying(false);
    };
  }, [url, duration]);

  // Wraps at the end of the passage.
  useEffect(() => {
    if (!playing) return;
    const element = audio.current;
    if (!element) return;
    let frame = 0;
    const wrap = () => {
      const { from, to } = bounds.current;
      const time = element.currentTime / duration;
      if (time >= to || time < from - 0.01) element.currentTime = from * duration;
      position.current = Math.min(to, Math.max(from, element.currentTime / duration));
    };
    const watch = () => {
      wrap();
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    // Frames stop in a hidden tab. The sound does not.
    element.addEventListener('timeupdate', wrap);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('timeupdate', wrap);
    };
  }, [playing, duration]);

  const seek = useCallback(
    (time: number) => {
      const { from, to } = bounds.current;
      const target = Math.min(to - 0.001, Math.max(from, time));
      position.current = target;
      if (audio.current) audio.current.currentTime = target * duration;
    },
    [duration],
  );

  const toggle = useCallback(() => {
    const element = audio.current;
    if (!element) return;
    if (wanted.current || !element.paused) {
      wanted.current = false;
      element.pause();
      return;
    }
    wanted.current = true;
    const { from, to } = bounds.current;
    if (position.current < from || position.current >= to - 0.002) position.current = from;
    // Pressing play again is also how a person retries after an error.
    if (element.error) {
      retries.current = 0;
      element.load();
    }
    element.currentTime = position.current * duration;
    element.play().catch((error: unknown) => {
      // Loading cancels a pending play. `canplay` takes it up again.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (!element.error) wanted.current = false;
    });
  }, [duration]);

  /** The passage can move while the sound is stopped. Play would then begin at its start. */
  const now = useCallback(() => {
    const { from, to } = bounds.current;
    return position.current < from || position.current > to ? from : position.current;
  }, []);
  return { playing, failed, toggle, seek, now };
}
