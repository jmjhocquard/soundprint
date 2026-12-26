import { MetronomeIcon } from '@phosphor-icons/react/dist/csr/Metronome';
import { PauseIcon } from '@phosphor-icons/react/dist/csr/Pause';
import { PlayIcon } from '@phosphor-icons/react/dist/csr/Play';
import { useRef } from 'react';
import { formatClock } from './clock.ts';
import { Button, useHint } from './controls.tsx';
import { Listening } from './Listening.tsx';
import { useMedia } from './useMedia.ts';
import type { Hearing, Player } from './usePlayer.ts';
import { usePlayhead } from './usePlayhead.ts';

interface ListenProps {
  player: Player;
  /** Seconds of the whole sound. */
  duration: number;
  /** Whether the artwork goes along while the sound plays. */
  moves: boolean;
  /** False when the person asked for less motion. Only the playhead moves then. */
  canMove: boolean;
  onMoves(on: boolean): void;
  hearing: Hearing;
  onHearing(change: Partial<Hearing>): void;
  /** Set when only what was measured is here: asks for the file, to hear it as well. */
  onOpen?: (() => void) | undefined;
}

/** Hears the passage. None of it changes the sheet. */
export function Listen(props: ListenProps) {
  const { player, duration, moves, canMove, onMoves, hearing, onHearing, onOpen } = props;
  const { playing } = player;
  const clock = useRef<HTMLSpanElement>(null);
  const fingers = useMedia('(pointer: coarse)');
  const hint = onOpen
    ? 'The audio itself is not kept, only what was measured in it. Open the file again to hear it.'
    : `Plays the passage.${fingers ? '' : ' The space bar does the same.'}`;
  const about = useHint(hint);
  usePlayhead(player, (time) => {
    const text = formatClock(time * duration);
    if (clock.current && clock.current.textContent !== text) clock.current.textContent = text;
  });
  return (
    <section className="listen" aria-label="Playback">
      <button
        type="button"
        className="play"
        aria-label={onOpen ? 'Open the file to hear it' : playing ? 'Pause' : 'Play'}
        data-hint={hint}
        aria-describedby={about.id}
        onClick={onOpen ?? player.toggle}
      >
        {playing ? <PauseIcon size={18} weight="fill" /> : <PlayIcon size={18} weight="fill" />}
        {about.note}
      </button>
      <p className="clock">
        <span ref={clock}>0:00.0</span>
      </p>
      <div className="listen-more">
        <Button
          className="listen-moves"
          label="Move with the sound"
          hint={
            canMove
              ? 'While the sound plays, the artwork goes along with it. How it moves is set under Motion.'
              : 'This device asks for less motion, so the artwork stays still while the sound plays.'
          }
          icon={<MetronomeIcon size={18} />}
          pressed={moves && canMove}
          disabled={!canMove}
          onClick={() => onMoves(!moves)}
        />
        <Listening hearing={hearing} onHearing={onHearing} />
      </div>
    </section>
  );
}
