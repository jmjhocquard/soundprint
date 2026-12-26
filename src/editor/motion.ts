import { PLAIN_MOTION } from '../doc/motion.ts';
import type { Doc, Motion } from '../doc/types.ts';

export const motionOf = (doc: Doc): Motion => doc.motion ?? PLAIN_MOTION;

export const setMotion = (doc: Doc, part: Partial<Motion>): Doc => ({
  ...doc,
  motion: { ...motionOf(doc), ...part },
});

/**
 * The document as it is at one moment of its passage, 0 to 1. While it moves, it
 * is also told how many seconds the passage takes.
 */
export const stillAt = (doc: Doc, at: number, seconds?: number): Doc =>
  setMotion(doc, { still: Math.max(0, Math.min(1, at)), ...(seconds && { seconds }) });
