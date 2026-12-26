import {
  BANDS,
  COLUMNS,
  FIGURE_POINTS,
  FIGURES,
  type Onset,
  type SoundMap,
} from '../audio/soundmap.ts';

export interface Range {
  /** Shares of the file, 0 to 1. */
  from: number;
  to: number;
}

/** The shortest passage worth drawing, as a share of the sound. */
export const SHORTEST_PASSAGE = 0.01;

export interface Reading {
  /** Levels at or below this print as nothing, 0 to 1. */
  floor: number;
  /** Above 1 keeps only the loudest marks. Below 1 lifts quiet ones. */
  contrast: number;
  /** How far quiet passages are lifted towards loud ones, 0 to 1. Left out, not at all. */
  even?: number;
}

export interface Grid {
  columns: number;
  rows: number;
  /** Row by column: values[row * columns + column]. Row 0 is the lowest band. */
  values: Float32Array;
  /** Bilinear, both from 0 to 1. */
  at(u: number, v: number): number;
}

/** An attack, or a swell where sustained music has no attacks. */
export interface Landmark extends Onset {
  swell?: true;
}

/** The part of a sound the artwork is drawn from. Times inside it run from 0 to 1. */
export class Passage {
  readonly map: SoundMap;
  readonly range: Range;
  /** How much is heard of each moment, 0 to 1. Without it, all of everything. */
  readonly #gain: ((time: number) => number) | null;

  constructor(
    map: SoundMap,
    range: Range = { from: 0, to: 1 },
    gain: ((time: number) => number) | null = null,
  ) {
    this.map = map;
    this.range = range;
    this.#gain = gain;
  }

  /** The same passage while only some of it is heard. What is loud and quiet stays measured by the whole. */
  hushed(gain: (time: number) => number): Passage {
    return new Passage(this.map, this.range, gain);
  }

  /**
   * All of it, whatever is heard now. What places, orders or scales the marks of
   * a drawing goes by this, so that they change in size but never jump about.
   */
  get whole(): Passage {
    return this.#gain ? new Passage(this.map, this.range) : this;
  }

  /** How much is heard of a moment, 0 to 1. */
  heard(time: number): number {
    return this.#gain ? this.#gain(time) : 1;
  }

  /** A part of it, given in its own times. */
  part(from: number, to: number): Passage {
    const span = this.range.to - this.range.from;
    const range = { from: this.range.from + from * span, to: this.range.from + to * span };
    const gain = this.#gain;
    return new Passage(this.map, range, gain && ((time) => gain(from + time * (to - from))));
  }

  /** Lowers the values of rows that run through the passage by what is heard. */
  hush<T extends Float32Array>(values: T, columns: number): T {
    if (!this.#gain) return values;
    const gain = this.#gain;
    const shares = Float32Array.from({ length: columns }, (_, c) => gain((c + 0.5) / columns));
    for (let i = 0; i < values.length; i++) {
      (values[i] as number) *= shares[i % columns] as number;
    }
    return values;
  }

  #heard<T extends Onset>(moments: readonly T[]): T[] {
    const gain = this.#gain;
    if (!gain) return [...moments];
    return moments.flatMap((moment) => {
      const share = gain(moment.time);
      return share < 0.02 ? [] : { ...moment, strength: moment.strength * share };
    });
  }

  get silent(): boolean {
    return this.map.peak === 0;
  }

  get seconds(): number {
    return (this.range.to - this.range.from) * this.map.duration;
  }

  /** Mean over each of `count` equal parts, from any track with one value per column. */
  track(source: Float32Array, count: number, blur = 0): Float32Array {
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      out[i] = this.#mean(count, i, (column) => source[column] as number);
    }
    return blur > 0 ? smooth(out, count, 1, blur * count) : out;
  }

  /** Loudness, 0 to 1 against the loudest part of the passage, on a decibel scale. */
  loudness(count: number, blur = 0): Float32Array {
    const level = this.track(this.map.rmsEnvelope, count);
    const most = level.reduce((a, b) => Math.max(a, b), 0);
    const out = level.map((value) =>
      value > 0 ? Math.max(0, 1 + (20 * Math.log10(value / most)) / 48) : 0,
    );
    return this.hush(blur > 0 ? smooth(out, count, 1, blur * count) : out, count);
  }

  /**
   * The spectrogram at the size the artwork needs. Blurs are shares of the
   * passage and of the band scale.
   */
  grid(columns: number, rows: number, reading: Reading, blurTime = 0, blurPitch = 0): Grid {
    const values = this.#levels(columns, rows, reading, blurTime, blurPitch);
    this.hush(values, columns);
    return { columns, rows, values, at: sampler(values, columns, rows) };
  }

  #levels(
    columns: number,
    rows: number,
    reading: Reading,
    blurTime: number,
    blurPitch: number,
  ): Float32Array {
    const { spectrum } = this.map;
    // Average over time first, for every band, then resample the bands.
    const byBand = new Float32Array(columns * BANDS);
    for (let c = 0; c < columns; c++) {
      this.#each(columns, c, (column, share) => {
        for (let b = 0; b < BANDS; b++) {
          (byBand[b * columns + c] as number) += (spectrum[column * BANDS + b] as number) * share;
        }
      });
    }
    let values = new Float32Array(columns * rows);
    for (let r = 0; r < rows; r++) {
      const low = (r * BANDS) / rows;
      const high = ((r + 1) * BANDS) / rows;
      if (rows >= BANDS) {
        const centre = Math.max(0, Math.min(BANDS - 1, (low + high) / 2 - 0.5));
        const b = Math.min(BANDS - 2, Math.floor(centre));
        const mix = centre - b;
        for (let c = 0; c < columns; c++) {
          values[r * columns + c] =
            (byBand[b * columns + c] as number) * (1 - mix) +
            (byBand[(b + 1) * columns + c] as number) * mix;
        }
      } else {
        for (let b = Math.floor(low); b < Math.ceil(high); b++) {
          const share = (Math.min(high, b + 1) - Math.max(low, b)) / (high - low);
          for (let c = 0; c < columns; c++) {
            (values[r * columns + c] as number) += (byBand[b * columns + c] as number) * share;
          }
        }
      }
    }
    if (blurTime > 0) values = smooth(values, columns, rows, blurTime * columns);
    if (blurPitch > 0) {
      values = transpose(
        smooth(transpose(values, columns, rows), rows, columns, blurPitch * rows),
        rows,
        columns,
      );
    }
    if (reading.even) evenOut(values, columns, reading.even);
    // Scale to the passage, so a quiet verse prints as fully as a loud one.
    let most = 0;
    for (const value of values) most = Math.max(most, value);
    const { floor, contrast } = reading;
    if (most > floor) {
      for (let i = 0; i < values.length; i++) {
        const level = Math.max(0, ((values[i] as number) - floor) / (most - floor));
        values[i] = level ** contrast;
      }
    } else values.fill(0);
    return values;
  }

  onsets(): Onset[] {
    return this.#heard(this.#attacks());
  }

  #attacks(): Onset[] {
    const { from, to } = this.range;
    return this.map.onsets
      .filter(({ time }) => time >= from && time <= to)
      .map((onset) => ({ ...onset, time: (onset.time - from) / (to - from) }));
  }

  /**
   * Up to `count` moments that shape the passage: its strongest attacks, or in
   * sustained music the places where a register swells to its loudest.
   */
  landmarks(count: number): Landmark[] {
    return this.#heard(this.#shaping(count));
  }

  #shaping(count: number): Landmark[] {
    const strongest = (list: Landmark[]) =>
      list
        .sort((a, b) => b.strength - a.strength)
        .slice(0, count)
        .sort((a, b) => a.time - b.time);
    const onsets = this.#attacks();
    if (onsets.length >= Math.min(8, count)) return strongest(onsets);

    const [columns, rows] = [96, 16];
    const values = this.#levels(columns, rows, { floor: 0.15, contrast: 1 }, 0.012, 0.03);
    const pan = this.track(this.map.balance, columns);
    const swells: Landmark[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 1; c < columns - 1; c++) {
        const value = values[r * columns + c] as number;
        if (value < 0.12) continue;
        let highest = true;
        for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1) && highest; y++) {
          for (let x = Math.max(0, c - 3); x <= Math.min(columns - 1, c + 3); x++) {
            const other = values[y * columns + x] as number;
            if (other > value || (other === value && (y < r || (y === r && x < c)))) {
              highest = false;
            }
          }
        }
        if (!highest) continue;
        swells.push({
          time: (c + 0.5) / columns,
          strength: value,
          pitch: (r + 0.5) / rows,
          pan: pan[c] as number,
          swell: true,
        });
      }
    }
    return strongest([...onsets, ...swells]);
  }

  /** Section starts inside the passage, first 0, last 1. */
  sections(): number[] {
    const { from, to } = this.range;
    const inside = this.map.sections
      .map((time) => (time - from) / (to - from))
      .filter((time) => time > 0.01 && time < 0.99);
    return [0, ...inside, 1];
  }

  /** Index of the section that holds a time, and how many there are. */
  sectionAt(time: number, sections = this.sections()): number {
    let index = 0;
    // A mark exactly on a boundary may not change sides with the rounding of its place.
    const at = time + 1e-9;
    while (index < sections.length - 2 && at >= (sections[index + 1] as number)) index++;
    return index;
  }

  /** The left and right pairs captured nearest to a time. */
  figure(time: number): Float32Array {
    const { from, to } = this.range;
    const index = Math.max(
      0,
      Math.min(FIGURES - 1, Math.floor((from + time * (to - from)) * FIGURES)),
    );
    const start = index * FIGURE_POINTS * 2;
    return this.map.figures.subarray(start, start + FIGURE_POINTS * 2);
  }

  #each(count: number, index: number, visit: (column: number, share: number) => void): void {
    const { from, to } = this.range;
    const start = (from + ((to - from) * index) / count) * COLUMNS;
    const end = (from + ((to - from) * (index + 1)) / count) * COLUMNS;
    if (end - start >= 1) {
      for (let c = Math.floor(start); c < Math.min(COLUMNS, Math.ceil(end)); c++) {
        visit(c, (Math.min(end, c + 1) - Math.max(start, c)) / (end - start));
      }
      return;
    }
    // Finer than the map: blend the two nearest columns.
    const centre = Math.max(0, Math.min(COLUMNS - 1, (start + end) / 2 - 0.5));
    const c = Math.min(COLUMNS - 2, Math.floor(centre));
    visit(c, 1 - (centre - c));
    visit(c + 1, centre - c);
  }

  #mean(count: number, index: number, read: (column: number) => number): number {
    let sum = 0;
    this.#each(count, index, (column, share) => {
      sum += read(column) * share;
    });
    return sum;
  }
}

function sampler(values: Float32Array, columns: number, rows: number) {
  return (u: number, v: number): number => {
    const x = Math.max(0, Math.min(columns - 1, u * columns - 0.5));
    const y = Math.max(0, Math.min(rows - 1, v * rows - 0.5));
    const c = Math.min(columns - 1, Math.floor(x));
    const r = Math.min(rows - 1, Math.floor(y));
    const c1 = Math.min(columns - 1, c + 1);
    const r1 = Math.min(rows - 1, r + 1);
    const fx = x - c;
    const fy = y - r;
    const a = values[r * columns + c] as number;
    const b = values[r * columns + c1] as number;
    const d = values[r1 * columns + c] as number;
    const e = values[r1 * columns + c1] as number;
    return (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
  };
}

/** Three box passes along each row, close to a Gaussian. `sigma` is in cells. */
export function smooth(
  values: Float32Array,
  columns: number,
  rows: number,
  sigma: number,
): Float32Array<ArrayBuffer> {
  let from = Float32Array.from(values);
  const radius = Math.round(sigma);
  if (radius < 1) return from;
  for (let pass = 0; pass < 3; pass++) {
    const to = new Float32Array(from.length);
    for (let r = 0; r < rows; r++) {
      const base = r * columns;
      const read = (c: number) => from[base + Math.max(0, Math.min(columns - 1, c))] as number;
      let sum = 0;
      for (let c = -radius; c <= radius; c++) sum += read(c);
      for (let c = 0; c < columns; c++) {
        to[base + c] = sum / (radius * 2 + 1);
        sum += read(c + radius + 1) - read(c - radius);
      }
    }
    from = to;
  }
  return from;
}

/** Sound this far below the loudest is background, and is not lifted any further. */
const BACKGROUND = 0.12;

/**
 * Lifts quiet stretches of every row together, so that a break shows what is
 * played in it and not a hole between two blocks. What stands out within a
 * stretch still does.
 */
export function evenOut(values: Float32Array | Float64Array, columns: number, share: number): void {
  const peaks = new Float32Array(columns);
  for (let i = 0; i < values.length; i++) {
    const c = i % columns;
    peaks[c] = Math.max(peaks[c] as number, values[i] as number);
  }
  const most = peaks.reduce((a, b) => Math.max(a, b), 0);
  if (most <= 0) return;
  // The loudest of what is near, so that single notes keep their shape.
  const reach = Math.max(1, Math.round(columns * 0.03));
  const near = peaks.map((_, c) => {
    let top = 0;
    for (let k = Math.max(0, c - reach); k <= Math.min(columns - 1, c + reach); k++) {
      top = Math.max(top, peaks[k] as number);
    }
    return Math.max(top / most, BACKGROUND);
  });
  const around = smooth(near, columns, 1, columns * 0.012);
  for (let i = 0; i < values.length; i++) {
    (values[i] as number) *= (around[i % columns] as number) ** -share;
  }
}

function transpose(values: Float32Array, columns: number, rows: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(values.length);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) out[c * rows + r] = values[r * columns + c] as number;
  }
  return out;
}
