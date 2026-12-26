import { BANDS, COLUMNS, type SoundMap } from '../audio/soundmap.ts';
import { mix } from '../doc/colour.ts';
import type { Plates } from './plates.ts';

export type Registers = readonly [Float32Array, Float32Array, Float32Array];

/** Less than this at its loudest is the floor of a recording, not a part of the music. */
const FAINT = 0.3;
/** What of the decibel scale is left out at the bottom, so that the rhythm shows. */
const FLOOR = 0.4;

const known = new WeakMap<SoundMap, Registers>();

/**
 * Lows, middles and highs over the whole sound, a value for each column, each
 * register against its own loudest moment. The bounds are those that `Lows`,
 * `Middles` and `Highs` have wherever something follows the sound.
 */
export function registersOf(map: SoundMap): Registers {
  const kept = known.get(map);
  if (kept) return kept;
  const third = BANDS / 3;
  const register = (at: number) => {
    const levels = new Float32Array(COLUMNS);
    let most = FAINT;
    for (let c = 0; c < COLUMNS; c++) {
      let sum = 0;
      for (let b = at * third; b < (at + 1) * third; b++) {
        sum += (map.spectrum[c * BANDS + b] as number) ** 2;
      }
      const level = Math.sqrt(sum / third);
      levels[c] = level;
      most = Math.max(most, level);
    }
    return levels.map((level) => Math.max(0, (level / most - FLOOR) / (1 - FLOOR)));
  };
  const registers: Registers = [register(0), register(1), register(2)];
  known.set(map, registers);
  return registers;
}

interface Strip {
  map: SoundMap;
  range: { from: number; to: number };
  /** The part of the sound that is in sight. */
  sight: { from: number; to: number };
  plates: Plates;
  width: number;
  height: number;
}

/** Room for the marks of the attacks, under the three rows. */
const TICKS = 8;

/** Prints the sound: a row for each register in an ink of its own, highs on top. */
export function drawStrip(canvas: HTMLCanvasElement, strip: Strip): void {
  const { map, range, sight, plates, width, height } = strip;
  const density = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  const context = canvas.getContext('2d');
  if (!context) return;
  context.scale(density, density);
  const inks = [...plates.registers, plates.words];
  const paper = { hex: plates.paper, alpha: 1 };
  const pale = inks.map((hex) => mix({ hex, alpha: 1 }, paper, 0.72).hex);
  const inside = (time: number) => time >= range.from && time <= range.to;
  const inkAt = (row: number, time: number) => (inside(time) ? inks : pale)[row] as string;

  const ticks = height > 44 ? TICKS : 0;
  const gap = height > 44 ? 3 : 1;
  const room = (height - ticks - gap * 2) / 3;
  const pitch = 3;
  const [first, long] = [sight.from * COLUMNS, (sight.to - sight.from) * COLUMNS];
  const bars = Math.max(1, Math.floor(width / pitch));
  const placeOf = (time: number) => ((time - sight.from) / (sight.to - sight.from)) * width;
  registersOf(map).forEach((levels, row) => {
    const middle = (2 - row) * (room + gap) + room / 2;
    for (let i = 0; i < bars; i++) {
      const from = Math.min(COLUMNS - 1, Math.floor(first + (i * long) / bars));
      const to = Math.max(from + 1, Math.floor(first + ((i + 1) * long) / bars));
      let level = 0;
      for (let c = from; c < to; c++) level = Math.max(level, levels[c] as number);
      const tall = Math.max(1, level * room);
      context.fillStyle = inkAt(row, sight.from + ((i + 0.5) / bars) * (sight.to - sight.from));
      context.fillRect(i * pitch, middle - tall / 2, pitch - 1, tall);
    }
  });
  if (ticks) {
    for (const { time, strength } of map.onsets) {
      const tall = 2 + strength * (ticks - 4);
      context.fillStyle = inkAt(3, time);
      context.fillRect(placeOf(time), height - tall, 1, tall);
    }
  }
  for (const time of map.sections.slice(1, -1)) {
    context.fillStyle = inkAt(3, time);
    context.fillRect(placeOf(time), 0, 1, height);
  }
}
