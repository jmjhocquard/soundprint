import { Slider } from '@base-ui/react/slider';
import { MagnifyingGlassMinusIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlassMinus';
import { MagnifyingGlassPlusIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlassPlus';
import { PauseIcon } from '@phosphor-icons/react/dist/csr/Pause';
import { PlayIcon } from '@phosphor-icons/react/dist/csr/Play';
import { StampIcon } from '@phosphor-icons/react/dist/csr/Stamp';
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { type Range, SHORTEST_PASSAGE } from '../art/passage.ts';
import { formatDuration } from '../doc/figures.ts';
import { Button, useHint } from './controls.tsx';
import { Listening } from './Listening.tsx';
import type { Plates } from './plates.ts';
import type { Source } from './sources.ts';
import { drawStrip } from './strip.ts';
import { useMedia } from './useMedia.ts';
import type { Hearing, Player } from './usePlayer.ts';
import { useSize } from './useSize.ts';
import { useTapeZoom } from './useTapeZoom.ts';

const STEP = 0.001;

interface TransportProps {
  source: Pick<Source, 'map'>;
  range: Range;
  player: Player;
  /** The colours of the sheet, which the sound is printed in. */
  plates: Plates;
  follow: boolean;
  /** False when the person asked for less motion. Only the playhead moves then. */
  canFollow: boolean;
  /** What the switch for it is called, and what it says. */
  followSays: { label: string; hint: string };
  onFollow: (follow: boolean) => void;
  hearing: Hearing;
  onHearing: (change: Partial<Hearing>) => void;
  /** Set when only what was measured is here: asks for the file, to hear it as well. */
  onListen?: (() => void) | undefined;
  /** In front of everything else. */
  lead?: ReactNode;
  onRange: (range: Range) => void;
}

export function Transport(props: TransportProps) {
  const {
    source,
    range,
    player,
    plates,
    follow,
    canFollow,
    followSays,
    onFollow,
    onListen,
    onRange,
  } = props;
  const { map } = source;
  const frame = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const seek = useRef<HTMLInputElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const { width, height } = useSize(track);
  const { playing, now } = player;
  const tape = useTapeZoom(frame, track, width, now);
  const { zoom, sight, follow: turn } = tape;
  const fingers = useMedia('(pointer: coarse)');
  const playHint = onListen
    ? 'The audio itself is not kept, only what was measured in it. Open the file again to hear it.'
    : `Plays the passage.${fingers ? '' : ' The space bar does the same.'}`;
  const aboutPlay = useHint(playHint);
  const aboutPassage = useHint('The artwork is drawn from this passage.');
  const whole = range.from <= 0 && range.to >= 1;

  useLayoutEffect(() => {
    if (wave.current && width > 0) {
      const across = Math.min(width, (sight.to - sight.from) * width);
      drawStrip(wave.current, { map, range, sight, plates, width: across, height });
      wave.current.style.width = `${across}px`;
    }
  }, [map, range, sight, plates, width, height]);

  // Moves the playhead without rendering React on every frame.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new sound or passage moves the playhead too
  useEffect(() => {
    let ticking = 0;
    let read = -1;
    const show = () => {
      const time = now();
      if (head.current) head.current.style.transform = `translateX(${time * width}px)`;
      const text = formatClock(time * map.duration);
      if (clock.current && clock.current.textContent !== text) clock.current.textContent = text;
      if (seek.current) {
        seek.current.value = String(time);
        // Screen readers read each change out, so while it plays there are few.
        const part = Math.floor((time * map.duration) / 5);
        if (!playing || part !== read) seek.current.setAttribute('aria-valuetext', text);
        read = part;
      }
      if (!playing) return;
      turn(time * width);
      ticking = requestAnimationFrame(show);
    };
    show();
    return () => cancelAnimationFrame(ticking);
  }, [playing, now, width, map, range, turn]);

  const seekTo = (time: number) => {
    player.seek(time);
    const at = player.now();
    if (head.current) head.current.style.transform = `translateX(${at * width}px)`;
    const text = formatClock(at * map.duration);
    if (clock.current) clock.current.textContent = text;
    seek.current?.setAttribute('aria-valuetext', text);
  };

  return (
    <section className="transport" aria-label="Playback and passage">
      {props.lead}
      <div className="transport-keys">
        <button
          type="button"
          className="play"
          aria-label={onListen ? 'Open the file to hear it' : playing ? 'Pause' : 'Play'}
          data-hint={playHint}
          aria-describedby={aboutPlay.id}
          onClick={onListen ?? player.toggle}
        >
          {playing ? <PauseIcon size={22} weight="fill" /> : <PlayIcon size={22} weight="fill" />}
          {aboutPlay.note}
        </button>
        <p className="clock">
          <span ref={clock}>0:00</span>
          <span className="clock-length">
            {whole
              ? formatDuration(map.duration)
              : `${formatDuration(range.from * map.duration)}\u2013${formatDuration(range.to * map.duration)}`}
          </span>
        </p>
        <div className="transport-more">
          <Button
            bare
            label={followSays.label}
            hint={followSays.hint}
            icon={<StampIcon size={18} />}
            pressed={follow && canFollow}
            disabled={!canFollow}
            onClick={() => onFollow(!follow)}
          />
          <Listening hearing={props.hearing} onHearing={props.onHearing} />
          <Button
            bare
            label="Show more of the sound"
            icon={<MagnifyingGlassMinusIcon size={18} />}
            disabled={zoom === 1}
            onClick={tape.wider}
          />
          <Button
            bare
            label="Look closer at the sound"
            hint="Makes the sound longer, to choose a passage more exactly. Scroll sideways to move along it."
            icon={<MagnifyingGlassPlusIcon size={18} />}
            disabled={tape.atMost}
            onClick={tape.closer}
          />
        </div>
      </div>

      <div className="tape" data-zoomed={zoom > 1 || undefined}>
        <div className="registers" aria-hidden="true">
          <span>Highs</span>
          <span>Middles</span>
          <span>Lows</span>
        </div>
        <div className="tape-window" ref={frame} onScroll={tape.look}>
          <div className="tape-long" style={{ width: `${zoom * 100}%` }}>
            <Slider.Root
              className="passage"
              // Handles this close reach for the finger on their outer sides only.
              data-close={(range.to - range.from) * width < 60}
              value={[range.from, range.to]}
              min={0}
              max={1}
              step={STEP}
              largeStep={0.05}
              minStepsBetweenValues={SHORTEST_PASSAGE / STEP}
              thumbCollisionBehavior="none"
              onValueChange={([from, to]) => onRange({ from: from as number, to: to as number })}
            >
              <Slider.Control
                className="passage-control"
                data-hint="The artwork is drawn from this passage. Drag either end. Double-click for the whole sound."
                onDoubleClick={() => onRange({ from: 0, to: 1 })}
              >
                <Slider.Track className="passage-track">
                  <Slider.Indicator className="passage-fill" />
                  {(['Passage start', 'Passage end'] as const).map((label, index) => (
                    <Slider.Thumb
                      key={label}
                      index={index}
                      className="passage-thumb"
                      aria-describedby={aboutPassage.id}
                      getAriaLabel={() => label}
                      getAriaValueText={(_, value) => formatClock(value * map.duration)}
                    />
                  ))}
                </Slider.Track>
              </Slider.Control>
            </Slider.Root>
            {aboutPassage.note}
            <div
              className="wave"
              ref={track}
              data-hint="What the artwork hears: highs, middles and lows, each against its own loudest moment. Ticks mark attacks, tall lines mark where the music changes."
            >
              <canvas ref={wave} />
              <div className="playhead" ref={head} aria-hidden="true" />
              <input
                ref={seek}
                type="range"
                min={0}
                max={1}
                step={0.001}
                defaultValue={range.from}
                aria-label="Playback position"
                onInput={(event) => seekTo(Number(event.currentTarget.value))}
              />
            </div>
          </div>
        </div>
      </div>
      {player.failed && (
        <p className="transport-note" role="status">
          This browser measured the file but did not play it. Press play to try again.
        </p>
      )}
    </section>
  );
}

function formatClock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}.${Math.floor((seconds % 1) * 10)}`;
}
