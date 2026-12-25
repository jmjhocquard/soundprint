import { Slider } from '@base-ui/react/slider';
import { PauseIcon } from '@phosphor-icons/react/dist/csr/Pause';
import { PlayIcon } from '@phosphor-icons/react/dist/csr/Play';
import { StampIcon } from '@phosphor-icons/react/dist/csr/Stamp';
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { type Range, SHORTEST_PASSAGE } from '../art/passage.ts';
import { COLUMNS, type SoundMap } from '../audio/soundmap.ts';
import { formatDuration } from '../doc/figures.ts';
import { Button, useHint } from './controls.tsx';
import type { Source } from './sources.ts';
import { useMedia } from './useMedia.ts';
import type { Player } from './usePlayer.ts';
import { useSize } from './useSize.ts';

const STEP = 0.001;
const PRINT_ALONG = {
  label: 'Print along',
  hint: 'While the sound plays, each mark prints at the moment it was heard.',
};

interface TransportProps {
  source: Pick<Source, 'map'>;
  range: Range;
  player: Player;
  follow?: boolean;
  /** False when the person asked for less motion. Only the playhead moves then. */
  canFollow?: boolean;
  /** What the switch for it is called, and what it says. */
  followSays?: { label: string; hint: string };
  /** Left out where nothing prints along. */
  onFollow?: (follow: boolean) => void;
  /** Set when only what was measured is here: asks for the file, to hear it as well. */
  onListen?: (() => void) | undefined;
  /** In front of everything else. */
  lead?: ReactNode;
  onRange: (range: Range) => void;
}

export function Transport(props: TransportProps) {
  const { source, range, player, follow = false, canFollow = false, onFollow, onRange } = props;
  const { onListen, followSays = PRINT_ALONG } = props;
  const { map } = source;
  const track = useRef<HTMLDivElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const seek = useRef<HTMLInputElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const { width, height } = useSize(track);
  const { playing, now } = player;
  const fingers = useMedia('(pointer: coarse)');
  const playHint = onListen
    ? 'The audio itself is not kept, only what was measured in it. Open the file again to hear it.'
    : `Plays the passage in a loop.${fingers ? '' : ' The space bar does the same.'}`;
  const aboutPlay = useHint(playHint);
  const aboutPassage = useHint('The artwork is drawn from this passage.');
  const whole = range.from <= 0 && range.to >= 1;

  useLayoutEffect(() => {
    if (wave.current && width > 0) drawWave(wave.current, map, range, width, height);
  }, [map, range, width, height]);

  // Moves the playhead without rendering React on every frame.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new sound or passage moves the playhead too
  useEffect(() => {
    let frame = 0;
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
      if (playing) frame = requestAnimationFrame(show);
    };
    show();
    return () => cancelAnimationFrame(frame);
  }, [playing, now, width, map, range]);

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
        {onFollow && (
          <Button
            bare
            className="follow"
            label={followSays.label}
            hint={followSays.hint}
            icon={<StampIcon size={18} />}
            pressed={follow && canFollow}
            disabled={!canFollow}
            onClick={() => onFollow(!follow)}
          />
        )}
      </div>

      <div className="tape">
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
          data-hint="Loudness over time. Ticks mark attacks, tall lines mark where the music changes."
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

const INSIDE = { peak: '#6d7370', rms: '#e9ebe7', tick: '#a8aeaa', section: '#e9ebe7' };
const OUTSIDE = { peak: '#303432', rms: '#4b504e', tick: '#3a3f3c', section: '#5a605d' };

function drawWave(
  canvas: HTMLCanvasElement,
  map: SoundMap,
  range: Range,
  width: number,
  height: number,
): void {
  const density = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  const context = canvas.getContext('2d');
  if (!context) return;
  context.scale(density, density);
  const ticks = height > 40 ? 9 : 0;
  const middle = (height - ticks) / 2;
  const reach = middle - 1;
  const scale = map.peak || 1;
  const bars = Math.max(1, Math.floor(width / 2));
  for (let i = 0; i < bars; i++) {
    const from = Math.floor((i * COLUMNS) / bars);
    const to = Math.max(from + 1, Math.floor(((i + 1) * COLUMNS) / bars));
    let peak = 0;
    let rms = 0;
    for (let c = from; c < to; c++) {
      peak = Math.max(peak, map.peakEnvelope[c] as number);
      rms = Math.max(rms, map.rmsEnvelope[c] as number);
    }
    const time = (i + 0.5) / bars;
    const tone = time >= range.from && time <= range.to ? INSIDE : OUTSIDE;
    const x = (i * width) / bars;
    const tall = Math.max(0.5, (peak / scale) * reach);
    const short = (rms / scale) * reach;
    context.fillStyle = tone.peak;
    context.fillRect(x, middle - tall, 1.25, tall * 2);
    context.fillStyle = tone.rms;
    context.fillRect(x, middle - short, 1.25, short * 2);
  }
  const toneAt = (time: number) => (time >= range.from && time <= range.to ? INSIDE : OUTSIDE);
  if (ticks) {
    for (const { time, strength } of map.onsets) {
      context.fillStyle = toneAt(time).tick;
      const tall = 2 + strength * (ticks - 3);
      context.fillRect(time * width, height - tall, 1, tall);
    }
  }
  for (const time of map.sections.slice(1, -1)) {
    context.fillStyle = toneAt(time).section;
    context.fillRect(time * width, 0, 1, height);
  }
}
