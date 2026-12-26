import { Slider } from '@base-ui/react/slider';
import { MagnifyingGlassMinusIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlassMinus';
import { MagnifyingGlassPlusIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlassPlus';
import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { type Range, SHORTEST_PASSAGE } from '../art/passage.ts';
import { formatClock, passageWords } from './clock.ts';
import { Button, pressable, useHint } from './controls.tsx';
import type { Plates } from './plates.ts';
import type { Source } from './sources.ts';
import { drawStrip } from './strip.ts';
import type { TapeSpot } from './throat.ts';
import type { Player } from './usePlayer.ts';
import { usePlayhead } from './usePlayhead.ts';
import { useSize } from './useSize.ts';
import { useTapeZoom } from './useTapeZoom.ts';

const STEP = 0.001;

interface TransportProps {
  source: Pick<Source, 'map'>;
  range: Range;
  player: Player;
  /** The colours of the sheet, which the sound is printed in. */
  plates: Plates;
  /** Told where the sound lies on the screen. */
  spot: TapeSpot;
  /** Only one line of it, with the whole sound. */
  folded: boolean;
  /** Which recording it is, at the start of the line above the sound. */
  lead?: ReactNode;
  onRange: (range: Range) => void;
}

/** The recording, printed along the paper, and the passage of it that the sheet is made of. */
export function Transport(props: TransportProps) {
  const { source, range, player, plates, spot, folded, lead, onRange } = props;
  const { map } = source;
  const frame = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const seek = useRef<HTMLInputElement>(null);
  /** The part of the sound that a screen reader was told last. */
  const told = useRef(-1);
  const { width, height } = useSize(track);
  const { playing, now } = player;
  const tape = useTapeZoom(frame, track, width, now, folded);
  const { zoom, sight, follow: turn } = tape;
  const aboutPassage = useHint('The artwork is drawn from this passage.');
  const whole = range.from <= 0 && range.to >= 1;

  useLayoutEffect(() => {
    if (wave.current && width > 0) {
      const across = Math.min(width, (sight.to - sight.from) * width);
      drawStrip(wave.current, { map, range, sight, plates, width: across, height });
      wave.current.style.width = `${across}px`;
    }
  }, [map, range, sight, plates, width, height]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: these say that it lies elsewhere
  useLayoutEffect(() => {
    const [long, seen] = [track.current, frame.current].map((one) => one?.getBoundingClientRect());
    if (!long || !seen) return;
    spot.set({
      ...{ left: long.left, width: long.width, from: seen.left, to: seen.right },
      ...(folded && { band: document.documentElement.clientWidth }),
    });
  }, [spot, width, sight, folded]);
  useLayoutEffect(() => () => spot.set(null), [spot]);

  usePlayhead(player, (time) => {
    if (head.current) head.current.style.transform = `translateX(${time * width}px)`;
    if (seek.current) {
      seek.current.value = String(time);
      // Screen readers read each change out, so while it plays there are few.
      const part = Math.floor((time * map.duration) / 5);
      if (!playing || part !== told.current) {
        seek.current.setAttribute('aria-valuetext', formatClock(time * map.duration));
      }
      told.current = part;
    }
    if (playing) turn(time * width);
  });

  const words = passageWords(range.from * map.duration, range.to * map.duration);
  return (
    <section className="transport" aria-label="Passage">
      <div className="strip-top">
        {lead}
        <p className="strip-range">
          {whole ? (
            'The whole sound is on the sheet'
          ) : (
            <>
              On the sheet <span>{words.span}</span>, {words.long}
            </>
          )}
        </p>
        <div className="strip-zoom">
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
            <div
              className="wave"
              ref={track}
              data-hint="Highs, middles and lows, each against its own loudest moment. Ticks mark attacks, tall lines where the music changes."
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
                onInput={(event) => {
                  told.current = -1;
                  player.seek(Number(event.currentTarget.value));
                }}
              />
            </div>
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
                {...pressable}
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
          </div>
        </div>
      </div>
    </section>
  );
}
