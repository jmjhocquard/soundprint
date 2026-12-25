import type { DotLayer } from '../art/geometry.ts';
import { createRandom } from '../audio/random.ts';
import { toRgb } from '../doc/colour.ts';
import type { TextureKind } from '../doc/types.ts';
import type { PictureNode, TextureNode } from '../scene/types.ts';

/** Pixels as `ImageData` holds them: red, green, blue and alpha, not premultiplied. */
export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  /** The same picture as a file that can go into an SVG or a PDF as it is. */
  jpeg?: Uint8Array<ArrayBuffer>;
}

/** The pixels of a picture, or undefined while they are not there. */
export type Pictures = (asset: string) => Raster | undefined;

/**
 * What is printed of a picture: pixels, or the dots of a screen, which stay
 * sharp at any size. Dots are in pixels of the picture.
 */
export type Printed =
  | { kind: 'pixels'; raster: Raster }
  | { kind: 'dots'; layer: DotLayer; width: number; height: number };

/** Dots, or squares of a dither, along the short side of a picture. */
const SCREEN = 96;
const DITHER = 240;
/** A square of a dither takes several pixels, so that smoothing leaves it square. */
const SQUARE = 6;

const treated = new WeakMap<Raster, Map<string, Printed>>();

/** A picture as its node prints it. Worked out once for each look. */
export function printed(node: PictureNode, raster: Raster): Printed {
  const { treatment } = node;
  if (treatment === 'none') return { kind: 'pixels', raster };
  const key = treatment === 'grey' ? treatment : `${treatment} ${node.hex}`;
  let looks = treated.get(raster);
  if (!looks) {
    looks = new Map();
    treated.set(raster, looks);
  }
  let look = looks.get(key);
  if (!look) {
    look = treat(raster, treatment, node.hex);
    // Trying out colours should not keep a copy of the picture for each.
    if (looks.size >= 4) looks.delete(looks.keys().next().value as string);
    looks.set(key, look);
  }
  return look;
}

function treat(
  raster: Raster,
  treatment: Exclude<PictureNode['treatment'], 'none'>,
  hex: string,
): Printed {
  switch (treatment) {
    case 'grey':
      return pixels(raster, (r, g, b, a) => {
        const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        return [light, light, light, a];
      });
    case 'silhouette': {
      const ink = bytes(hex);
      return pixels(raster, (_r, _g, _b, a) => [...ink, a]);
    }
    case 'duotone': {
      const ink = bytes(hex);
      // The paper shows through where the picture is light.
      return pixels(raster, (r, g, b, a) => [...ink, darkness(r, g, b) * a]);
    }
    case 'halftone':
      return { kind: 'dots', ...halftone(raster) };
    case 'dither':
      return { kind: 'pixels', raster: dither(raster, bytes(hex)) };
  }
}

type Pixel = readonly [number, number, number, number];
const bytes = (hex: string) =>
  toRgb(hex).map((value) => Math.round(value * 255)) as unknown as readonly [
    number,
    number,
    number,
  ];
const darkness = (r: number, g: number, b: number) =>
  1 - (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

function pixels(
  { width, height, data }: Raster,
  change: (r: number, g: number, b: number, a: number) => Pixel,
): Printed {
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const pixel = change(
      data[i] as number,
      data[i + 1] as number,
      data[i + 2] as number,
      data[i + 3] as number,
    );
    out[i] = pixel[0];
    out[i + 1] = pixel[1];
    out[i + 2] = pixel[2];
    out[i + 3] = pixel[3];
  }
  return { kind: 'pixels', raster: { width, height, data: out } };
}

/** Sums of darkness over everything above and to the left, so the mean of any box takes four reads. */
function sums({ width, height, data }: Raster) {
  const row = width + 1;
  const table = new Float64Array(row * (height + 1));
  for (let y = 0; y < height; y++) {
    let line = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const alpha = (data[i + 3] as number) / 255;
      line += darkness(data[i] as number, data[i + 1] as number, data[i + 2] as number) * alpha;
      table[(y + 1) * row + x + 1] = (table[y * row + x + 1] as number) + line;
    }
  }
  /** Mean darkness of a box, white outside the picture. */
  return (left: number, top: number, right: number, bottom: number): number => {
    const clampX = (x: number) => Math.max(0, Math.min(width, Math.round(x)));
    const clampY = (y: number) => Math.max(0, Math.min(height, Math.round(y)));
    const [l, t] = [clampX(left), clampY(top)];
    const [r, b] = [Math.max(l, clampX(right)), Math.max(t, clampY(bottom))];
    if (r === l || b === t) return 0;
    const sum =
      (table[b * row + r] as number) -
      (table[t * row + r] as number) -
      (table[b * row + l] as number) +
      (table[t * row + l] as number);
    return sum / ((r - l) * (b - t));
  };
}

/** Dots on a grid turned by 45 degrees, as large as the picture is dark there. */
function halftone(raster: Raster): { layer: DotLayer; width: number; height: number } {
  const { width, height } = raster;
  const mean = sums(raster);
  const pitch = Math.min(width, height) / SCREEN;
  const points: number[] = [];
  const radii: number[] = [];
  const step = pitch / Math.SQRT2;
  const [columns, rows] = [Math.ceil(width / step), Math.ceil(height / step)];
  for (let row = 0; row <= rows; row++) {
    // Every other place of a grid with half the distance is the same grid, turned.
    for (let column = row % 2; column <= columns; column += 2) {
      const [x, y] = [column * step, row * step];
      const dark = mean(x - step, y - step, x + step, y + step);
      if (dark < 0.02) continue;
      points.push(x, y);
      // Dots of this area. They touch at about three quarters and close up beyond.
      radii.push(pitch * Math.sqrt(dark / Math.PI) * (dark > 0.75 ? 1 + (dark - 0.75) * 1.02 : 1));
    }
  }
  const layer: DotLayer = {
    ...{ kind: 'dots', ink: 0 },
    points: Float32Array.from(points),
    radii: Float32Array.from(radii),
    times: new Float32Array(radii.length),
  };
  return { layer, width, height };
}

/** Two tones by handing the error of each square on to its neighbours, after Atkinson. */
function dither(raster: Raster, ink: readonly [number, number, number]): Raster {
  const { width, height } = raster;
  const mean = sums(raster);
  const size = Math.max(1, Math.min(width, height) / DITHER);
  const [columns, rows] = [
    Math.max(1, Math.round(width / size)),
    Math.max(1, Math.round(height / size)),
  ];
  const [across, down] = [width / columns, height / rows];
  const tone = new Float32Array(columns * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      tone[y * columns + x] = mean(x * across, y * down, (x + 1) * across, (y + 1) * down);
    }
  }
  const out = new Uint8ClampedArray(columns * rows * SQUARE * SQUARE * 4);
  const line = columns * SQUARE;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const value = tone[y * columns + x] as number;
      const on = value >= 0.5;
      const share = (value - (on ? 1 : 0)) / 8;
      for (const [dx, dy] of ATKINSON) {
        const [nx, ny] = [x + dx, y + dy];
        if (nx < 0 || nx >= columns || ny >= rows) continue;
        const i = ny * columns + nx;
        tone[i] = (tone[i] as number) + share;
      }
      // Everything is in the colour of the ink, or its edges would turn dark.
      for (let py = 0; py < SQUARE; py++) {
        for (let px = 0; px < SQUARE; px++) {
          const i = ((y * SQUARE + py) * line + x * SQUARE + px) * 4;
          [out[i], out[i + 1], out[i + 2]] = ink;
          out[i + 3] = on ? 255 : 0;
        }
      }
    }
  }
  return { width: line, height: rows * SQUARE, data: out };
}

const ATKINSON = [
  [1, 0],
  [2, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
  [0, 2],
] as const;

/** A piece of a surface that repeats without a seam. */
export interface Tile {
  /** Both sides, in pixels. A power of two. */
  size: number;
  /** Both sides, in millimetres. */
  length: number;
  alpha: Uint8ClampedArray;
}

const TILE = 1024;
/** Pixels for the grain of each kind. Coarse things need more of them to be round. */
const GRAIN: Record<TextureKind, number> = {
  paper: 4,
  grain: 3,
  fibres: 4,
  speckle: 8,
  copy: 4,
  screen: 64,
};

const surfaces = new Map<string, Uint8ClampedArray>();
const MOST_SURFACES = 16;

/** The same surface for the same seed, whatever it is drawn on and how large. */
export function tileOf({
  texture,
  grain,
  amount,
  seed,
}: Pick<TextureNode, 'texture' | 'grain' | 'amount' | 'seed'>): Tile {
  const strength = Math.max(0, Math.min(1, amount));
  const key = `${texture} ${seed} ${strength}`;
  let alpha = surfaces.get(key);
  if (alpha) surfaces.delete(key);
  else {
    const values = SURFACES[texture](createRandom(seed), strength);
    alpha = new Uint8ClampedArray(values.length);
    for (let i = 0; i < values.length; i++) alpha[i] = Math.round((values[i] as number) * 255);
  }
  surfaces.set(key, alpha);
  if (surfaces.size > MOST_SURFACES) surfaces.delete(surfaces.keys().next().value as string);
  const length = (TILE / GRAIN[texture]) * Math.max(0.01, grain);
  return { size: TILE, length, alpha };
}

type Random = () => number;
const MASK = TILE - 1;

/** Smooth noise from 0 to 1 whose lattice, `cell` pixels wide, wraps around. */
function noise(random: Random, cell: number): Float32Array {
  const count = Math.max(1, Math.round(TILE / cell));
  const lattice = Float32Array.from({ length: count * count }, random);
  const out = new Float32Array(TILE * TILE);
  const ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < TILE; y++) {
    const v = (y / TILE) * count;
    const [top, sy] = [Math.floor(v), ease(v % 1)];
    const [a, b] = [top * count, ((top + 1) % count) * count];
    for (let x = 0; x < TILE; x++) {
      const u = (x / TILE) * count;
      const [left, sx] = [Math.floor(u), ease(u % 1)];
      const right = (left + 1) % count;
      const upper = mix(lattice[a + left] as number, lattice[a + right] as number, sx);
      const lower = mix(lattice[b + left] as number, lattice[b + right] as number, sx);
      out[y * TILE + x] = mix(upper, lower, sy);
    }
  }
  return out;
}

const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
/** 0 below `from`, 1 above `to`. */
const ramp = (value: number, from: number, to: number) => clamp((value - from) / (to - from));

/** Covers what a round spot covers, with a soft edge one pixel wide. */
function spot(out: Float32Array, cx: number, cy: number, radius: number, strength: number): void {
  const reach = Math.ceil(radius + 1);
  const [x0, y0] = [Math.floor(cx), Math.floor(cy)];
  for (let y = y0 - reach; y <= y0 + reach; y++) {
    for (let x = x0 - reach; x <= x0 + reach; x++) {
      const cover = clamp(radius + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)) * strength;
      if (cover <= 0) continue;
      const i = (y & MASK) * TILE + (x & MASK);
      out[i] = Math.max(out[i] as number, cover);
    }
  }
}

const SURFACES: Record<TextureKind, (random: Random, amount: number) => Float32Array> = {
  /** Clouds of uneven thickness under a fine tooth. */
  paper(random, amount) {
    const layers = [128, 32, 8].map((cell) => noise(random, cell));
    const tooth = noise(random, 2);
    return tooth.map((fine, i) => {
      const [wide, middle, small] = layers.map((layer) => layer[i] as number) as [
        number,
        number,
        number,
      ];
      const cloud = wide * 0.4 + middle * 0.3 + small * 0.3;
      return ramp(cloud * 0.55 + fine * 0.45, 0.32, 0.95) * amount * 0.7;
    });
  },
  /** Film grain: more of it, and denser, with the amount. */
  grain(random, amount) {
    const fine = noise(random, GRAIN.grain);
    const finer = noise(random, GRAIN.grain / 2);
    const start = 0.72 - amount * 0.32;
    return fine.map((value, i) => {
      const both = value * 0.6 + (finer[i] as number) * 0.4;
      return ramp(both, start, start + 0.3) * (0.35 + amount * 0.65);
    });
  },
  /** Thin threads lying about, as in recycled board. */
  fibres(random, amount) {
    const out = new Float32Array(TILE * TILE);
    const count = Math.round(amount * 2200);
    for (let i = 0; i < count; i++) {
      let [x, y, angle] = [random() * TILE, random() * TILE, random() * Math.PI * 2];
      const bend = (random() - 0.5) * 0.12;
      const length = GRAIN.fibres * (4 + random() * random() * 22);
      const strength = 0.25 + random() * 0.75;
      for (let step = 0; step < length; step++) {
        spot(out, x, y, 0.6, strength);
        x += Math.cos(angle);
        y += Math.sin(angle);
        angle += bend;
      }
    }
    return out;
  },
  /** Spots of ink, most of them small. */
  speckle(random, amount) {
    const out = new Float32Array(TILE * TILE);
    const count = Math.round(amount * 2600);
    for (let i = 0; i < count; i++) {
      const [x, y] = [random() * TILE, random() * TILE];
      const radius = GRAIN.speckle * (0.12 + random() ** 5 * 1.1);
      spot(out, x, y, radius, 0.55 + random() * 0.45);
    }
    return out;
  },
  /** A tired copier: dust, and toner that comes and goes in stripes. */
  copy(random, amount) {
    const dust = noise(random, 2);
    const patches = noise(random, 64);
    const stripes = Float32Array.from({ length: TILE }, () => random() ** 14);
    const wander = noise(random, 256);
    return dust.map((value, i) => {
      const x = i & MASK;
      const from = 0.86 - amount * 0.3 - (patches[i] as number) * 0.12;
      const line = (stripes[x] as number) * ramp(wander[i] as number, 0.35, 0.7);
      return clamp(ramp(value, from, from + 0.08) * 0.85 + line * amount);
    });
  },
  /** Dots of one size, on a grid turned by 45 degrees. The amount is what they cover. */
  screen(_random, amount) {
    const out = new Float32Array(TILE * TILE);
    if (amount <= 0) return out;
    const pitch = GRAIN.screen;
    const light = amount <= 0.5;
    // Two dots in each square of the grid. Past a half, the gaps are the dots.
    const radius = pitch * Math.sqrt((light ? amount : 1 - amount) / (2 * Math.PI));
    for (let y = 0; y < TILE; y += pitch) {
      for (let x = 0; x < TILE; x += pitch) {
        spot(out, x, y, radius, 1);
        spot(out, x + pitch / 2, y + pitch / 2, radius, 1);
      }
    }
    return light ? out : out.map((value) => 1 - value);
  },
};

/** Half the size, each pixel the mean of four. For drawing a tile much smaller than it is. */
export function halved({ size, length, alpha }: Tile): Tile {
  const half = size / 2;
  const out = new Uint8ClampedArray(half * half);
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      const i = y * 2 * size + x * 2;
      out[y * half + x] =
        ((alpha[i] as number) +
          (alpha[i + 1] as number) +
          (alpha[i + size] as number) +
          (alpha[i + size + 1] as number)) /
        4;
    }
  }
  return { size: half, length, alpha: out };
}

/** The tile with only as many pixels as are seen at a resolution. */
export function tileFor(node: TextureNode, pixelsPerMillimetre: number): Tile {
  let tile = tileOf(node);
  while (tile.size > 16 && tile.size / 2 >= tile.length * pixelsPerMillimetre) tile = halved(tile);
  return tile;
}

/** A tile in one colour. */
export function tileRaster({ size, alpha }: Tile, hex: string): Raster {
  const [r, g, b] = bytes(hex);
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < alpha.length; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = alpha[i] as number;
  }
  return { width: size, height: size, data };
}
