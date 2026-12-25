import type { Direction, Motion } from './types.ts';

/** What a document moves like that says nothing about it. */
export const PLAIN_MOTION: Motion = {
  ...{ how: 'build', length: 0.08, depth: 1 },
  ...{ easing: 'soft', direction: 'forward', phase: 0 },
  still: null,
};

export const DIRECTIONS: readonly { id: Direction; name: string; hint: string }[] = [
  { id: 'forward', name: 'Forward', hint: 'The drawing goes along with the sound.' },
  { id: 'back', name: 'Back', hint: 'The drawing starts at its end and goes back.' },
  {
    id: 'both',
    name: 'There and back',
    hint: 'The end is reached halfway, and the last moment is the first one again. It loops without a jump.',
  },
];

/** Which moment of the drawing shows at a moment of the sound, both 0 to 1. */
export function drawnAt({ direction, phase }: Motion, at: number): number {
  const moved = at + phase;
  // The very end is an end, not the start of the next round.
  const turn = moved > 1 ? moved - 1 : moved;
  if (direction === 'forward') return turn;
  return direction === 'back' ? 1 - turn : 1 - Math.abs(1 - 2 * turn);
}
