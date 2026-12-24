import { type Frame, spreadPitch } from './local.ts';
import type { Passage } from './passage.ts';
import { lerp } from './types.ts';

export interface Figure {
  x: number;
  y: number;
  radius: number;
  time: number;
  pitch: number;
  strength: number;
}

/** The strongest moments that have room, as circles that never touch. */
export function figuresOf(
  passage: Passage,
  frame: Frame,
  figures: number,
  size: number,
  /** Below 1 they may lie over each other. */
  apart = 1,
): Figure[] {
  const wanted = Math.round(figures);
  const most = Math.sqrt((frame.width * frame.height) / wanted / Math.PI) * 1.1;
  const found: Figure[] = [];
  const moments = passage.landmarks(160).sort((a, b) => b.strength - a.strength);
  // Only the ones that may be drawn say how far apart the pitches are.
  const spread = spreadPitch(moments.slice(0, Math.max(10, wanted * 2)));
  // The first gets the most room. Each later one takes what is left where it sounds.
  for (const { time, pitch, strength } of moments) {
    if (found.length === wanted) break;
    const [x, y] = frame.place(lerp(0.06, 0.94, time), lerp(0.12, 0.88, spread(pitch)));
    let radius = Math.min(frame.short * 0.48, most * lerp(0.35, 1, strength ** 2));
    for (const other of found) {
      radius = Math.min(radius, Math.hypot(x - other.x, y - other.y) / apart - other.radius);
    }
    if (radius < frame.short * 0.045) continue;
    found.push({ x, y, radius, time, pitch: spread(pitch), strength });
  }
  return found.map((figure) => ({ ...figure, radius: figure.radius * size }));
}
