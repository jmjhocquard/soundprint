/**
 * Artwork is a list of layers. Each layer is one ink and one kind of mark,
 * packed in typed arrays so thousands of marks pass between threads for free.
 * The preview, PNG, SVG and PDF all draw from these same arrays.
 */

/** 0 to 15. 0 is the main ink, or the low end of a gradient. */
export type InkIndex = number;

interface LayerBase {
  ink: InkIndex;
  /** When each mark sounds, 0 to 1 through the passage. Used to follow playback. */
  times: Float32Array;
  /** How opaque the whole layer prints. Left out, it is solid. */
  alpha?: number;
}

/** Open or closed lines. Mark i runs from starts[i] to starts[i + 1]. */
export interface LineLayer extends LayerBase {
  kind: 'lines';
  points: Float32Array;
  starts: Uint32Array;
  widths: Float32Array;
  /** Draws curves through the midpoints instead of corners. */
  smooth: boolean;
  closed: boolean;
}

/** Filled outlines. */
export interface ShapeLayer extends LayerBase {
  kind: 'shapes';
  points: Float32Array;
  starts: Uint32Array;
  smooth: boolean;
  /** One path with holes, filled by the even-odd rule. */
  compound: boolean;
}

export interface DotLayer extends LayerBase {
  kind: 'dots';
  /** Centres. */
  points: Float32Array;
  radii: Float32Array;
}

export type Layer = LineLayer | ShapeLayer | DotLayer;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

class Floats {
  data = new Float32Array(1024);
  length = 0;
  push(value: number): void {
    if (this.length === this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    this.data[this.length++] = value;
  }
  done(): Float32Array {
    return this.data.slice(0, this.length);
  }
}

/** Collects lines for one ink. */
export class Lines {
  readonly #points = new Floats();
  readonly #widths = new Floats();
  readonly #times = new Floats();
  readonly #starts: number[] = [0];
  #width = 1;
  #time = 0;

  begin(width: number, time: number): this {
    this.end();
    this.#width = width;
    this.#time = time;
    return this;
  }
  to(x: number, y: number): void {
    this.#points.push(x);
    this.#points.push(y);
  }
  end(): void {
    const count = this.#points.length / 2;
    const start = this.#starts.at(-1) as number;
    if (count - start < 2) {
      this.#points.length = start * 2;
      return;
    }
    this.#starts.push(count);
    this.#widths.push(this.#width);
    this.#times.push(this.#time);
  }
  layer(ink: InkIndex, options: { smooth?: boolean; closed?: boolean } = {}): LineLayer {
    this.end();
    return {
      kind: 'lines',
      ink,
      points: this.#points.done(),
      starts: Uint32Array.from(this.#starts),
      widths: this.#widths.done(),
      times: this.#times.done(),
      smooth: options.smooth ?? false,
      closed: options.closed ?? false,
    };
  }
}

/** Collects filled outlines for one ink. */
export class Shapes {
  readonly #points = new Floats();
  readonly #times = new Floats();
  readonly #starts: number[] = [0];

  add(time: number, points: ArrayLike<number>): void {
    if (points.length < 6) return;
    for (let i = 0; i < points.length; i++) this.#points.push(points[i] as number);
    this.#starts.push(this.#points.length / 2);
    this.#times.push(time);
  }
  rect(time: number, x: number, y: number, width: number, height: number): void {
    this.add(time, [x, y, x + width, y, x + width, y + height, x, y + height]);
  }
  /**
   * A line whose width changes along its length, as one outline. `from` and
   * `to` pick a stretch of it. Its ends still follow the whole line, so
   * stretches in different inks meet without a corner.
   */
  ribbon(
    time: number,
    xy: ArrayLike<number>,
    widths: ArrayLike<number>,
    from = 0,
    to = xy.length / 2 - 1,
  ): void {
    const all = xy.length / 2;
    const count = to - from + 1;
    if (count < 2) return;
    const outline = new Float64Array(count * 4);
    for (let n = 0; n < count; n++) {
      const i = from + n;
      const a = Math.max(0, i - 1) * 2;
      const b = Math.min(all - 1, i + 1) * 2;
      const dx = (xy[b] as number) - (xy[a] as number);
      const dy = (xy[b + 1] as number) - (xy[a + 1] as number);
      const long = Math.hypot(dx, dy) || 1;
      const half = (widths[i] as number) / 2;
      const nx = (-dy / long) * half;
      const ny = (dx / long) * half;
      const x = xy[i * 2] as number;
      const y = xy[i * 2 + 1] as number;
      outline[n * 2] = x + nx;
      outline[n * 2 + 1] = y + ny;
      const back = (count * 2 - 1 - n) * 2;
      outline[back] = x - nx;
      outline[back + 1] = y - ny;
    }
    this.add(time, outline);
  }
  layer(ink: InkIndex, options: { smooth?: boolean; compound?: boolean } = {}): ShapeLayer {
    return {
      kind: 'shapes',
      ink,
      points: this.#points.done(),
      starts: Uint32Array.from(this.#starts),
      times: this.#times.done(),
      smooth: options.smooth ?? false,
      compound: options.compound ?? false,
    };
  }
}

export class Dots {
  readonly #points = new Floats();
  readonly #radii = new Floats();
  readonly #times = new Floats();

  add(time: number, x: number, y: number, radius: number): void {
    this.#points.push(x);
    this.#points.push(y);
    this.#radii.push(radius);
    this.#times.push(time);
  }
  layer(ink: InkIndex): DotLayer {
    return {
      kind: 'dots',
      ink,
      points: this.#points.done(),
      radii: this.#radii.done(),
      times: this.#times.done(),
    };
  }
}

/** One collector per ink. Empty inks are left out of the artwork. */
export function perInk<T extends Lines | Shapes | Dots>(make: () => T) {
  const inks: T[] = [];
  return {
    of(ink: InkIndex): T {
      inks[ink] ??= make();
      return inks[ink];
    },
    layers: (options?: { smooth?: boolean; closed?: boolean; compound?: boolean }): Layer[] =>
      // The main ink prints last, over the others.
      Object.entries(inks)
        .reverse()
        .map(([ink, collector]) =>
          (collector as { layer(i: InkIndex, o?: object): Layer }).layer(Number(ink), options),
        )
        .filter((layer) => layer.times.length > 0),
  };
}

export function buffersOf(layers: readonly Layer[]): ArrayBuffer[] {
  return layers.flatMap((layer) => {
    const arrays =
      layer.kind === 'dots'
        ? [layer.points, layer.radii, layer.times]
        : layer.kind === 'lines'
          ? [layer.points, layer.starts, layer.widths, layer.times]
          : [layer.points, layer.starts, layer.times];
    return arrays.map((array) => array.buffer as ArrayBuffer);
  });
}

export function pointCount(layers: readonly Layer[]): number {
  return layers.reduce((total, layer) => total + layer.points.length / 2, 0);
}
