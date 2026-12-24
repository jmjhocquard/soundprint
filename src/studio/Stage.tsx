import { useLayoutEffect, useRef } from 'react';
import { drawSheet } from '../render/canvas.ts';
import { FollowPrint } from '../render/follow.ts';
import type { Sheet } from '../sheet/model.ts';
import type { Player } from './usePlayer.ts';
import { useSize } from './useSize.ts';

/** Following keeps a plate per ink, so it works at a bounded size. */
const FOLLOW_LONGEST = 1800;

interface StageProps {
  sheet: Sheet | null;
  /** Width over height, known before the first sheet is drawn. */
  ratio: number;
  paper: string;
  player: Player;
  range: { from: number; to: number };
  seconds: number;
  /** Prints the sheet in time with the sound while it plays. */
  follow: boolean;
  rows: number;
}

export function Stage({ sheet, ratio, paper, player, range, seconds, follow, rows }: StageProps) {
  const bench = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const room = useSize(bench);
  const width = Math.floor(Math.min(room.width, room.height * ratio));
  const height = Math.floor(width / ratio);
  const following = follow && player.playing;
  const { now } = player;
  const { from, to } = range;

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || !sheet || width < 1 || following) return;
    const density = Math.min(3, window.devicePixelRatio || 1);
    element.width = Math.round(width * density);
    element.height = Math.round(height * density);
    const context = element.getContext('2d');
    if (!context) return;
    context.scale(element.width / sheet.width, element.height / sheet.height);
    drawSheet(context, sheet, { paper: true });
  }, [sheet, width, height, following]);

  // A layout effect, so it has let go of the canvas before the still sheet is drawn above.
  useLayoutEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context || !sheet || width < 1 || !following) return;
    const density = Math.min(3, window.devicePixelRatio || 1);
    const longest = Math.min(FOLLOW_LONGEST, Math.max(width, height) * density);
    const scale = longest / Math.max(sheet.width, sheet.height);
    const print = new FollowPrint(sheet, scale, rows);
    element.width = Math.round(sheet.width * scale);
    element.height = Math.round(sheet.height * scale);
    const lead = Math.min(0.03, 0.22 / Math.max(0.5, seconds * (to - from)));
    let frame = 0;
    const step = () => {
      print.draw(context, (now() - from) / (to - from), lead);
      frame = requestAnimationFrame(step);
    };
    step();
    return () => {
      cancelAnimationFrame(frame);
      print.close();
    };
  }, [sheet, width, height, following, now, from, to, seconds, rows]);

  return (
    <div className="bench" ref={bench}>
      <div className="sheet" style={{ width, height, background: paper }} data-empty={!sheet}>
        <canvas
          ref={canvas}
          role="img"
          aria-label={sheet ? `${sheet.title}. ${sheet.description}` : 'The sheet is being drawn'}
        />
      </div>
    </div>
  );
}
