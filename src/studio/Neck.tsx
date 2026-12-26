import { useSyncExternalStore } from 'react';
import type { Range } from '../art/passage.ts';
import { outlineOf, type TapeSpot, throatOf } from './throat.ts';

interface NeckProps {
  spot: TapeSpot;
  range: Range;
  /** The left edge of the stage in the window. */
  stage: number;
  sheet: { x: number; y: number; width: number };
}

/** The paper that runs from the passage down to the sheet, so that both are seen to be one piece. */
export function Neck({ spot, range, stage, sheet }: NeckProps) {
  const tape = useSyncExternalStore(spot.subscribe, spot.get);
  const throat = throatOf(range, tape, stage, sheet);
  if (!throat) return null;
  return (
    <svg className="neck" width="100%" height={Math.ceil(throat.tall)} aria-hidden="true">
      <linearGradient id="neck-bend" x1="0" x2="0" y1="0" y2="1">
        <stop className="neck-flat" offset="0" />
        <stop className="neck-bent" offset="0.5" />
        <stop className="neck-flat" offset="1" />
      </linearGradient>
      <path d={outlineOf(throat)} fill="url(#neck-bend)" />
    </svg>
  );
}
