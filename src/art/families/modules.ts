import { perInk, Shapes } from '../geometry.ts';
import { type Frame, frameOf, squares, toPage } from '../local.ts';
import type { Grid } from '../passage.ts';
import { type ArtInput, clamp, type Family, lerp, reader } from '../types.ts';

type Point = [number, number];
/** Outlines in a square from 0 to 1, y down. */
type Block = Point[][];

const QUARTER = Math.PI / 2;

/** Points along a quarter or more of a circle. */
function arc(x: number, y: number, radius: number, from: number, to: number): Point[] {
  const steps = Math.max(4, Math.ceil((Math.abs(to - from) / QUARTER) * 40));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = lerp(from, to, i / steps);
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)] as Point;
  });
}

const SQUARE: Block = [
  [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
];
const TRIANGLE: Block = [
  [
    [0, 0],
    [1, 0],
    [0, 1],
  ],
];
const PIE: Block = [[[0, 0], ...arc(0, 0, 1, 0, QUARTER)]];
const HALF: Block = [arc(0, 0.5, 0.5, -QUARTER, QUARTER)];
const DISC: Block = [arc(0.5, 0.5, 0.5, 0, QUARTER * 4).slice(0, -1)];
const LEAF: Block = [
  [...arc(1, 0, 1, QUARTER, QUARTER * 2), ...arc(0, 1, 1, -QUARTER, 0).slice(1, -1)],
];
const BOW: Block = [[...arc(0, 0, 1, 0, QUARTER), ...arc(0, 0, 0.5, QUARTER, 0)]];
/** A square with a half circle taken out of one side. */
const ARCH: Block = [
  [[0, 0], [1, 0], [1, 1], [0, 1], ...arc(0, 0.5, 0.5, QUARTER, -QUARTER).slice(1, -1)],
];
const bars = (count: number): Block =>
  Array.from({ length: count }, (_, i) => {
    const thick = 1 / (count * 2 - 1);
    const y = i * 2 * thick;
    return [
      [0, y],
      [1, y],
      [1, y + thick],
      [0, y + thick],
    ] as Point[];
  });
const SMALL_DISC: Block = [arc(0.5, 0.5, 0.22, 0, QUARTER * 4).slice(0, -1)];

/** From light to heavy, for each register. Lows get the round and massive ones, highs the pointed. */
const SETS: readonly (readonly Block[])[] = [
  [SMALL_DISC, HALF, DISC, ARCH, SQUARE],
  [SMALL_DISC, BOW, LEAF, PIE, PIE],
  [SMALL_DISC, bars(4), TRIANGLE, bars(3), TRIANGLE],
];

export const modules: Family = {
  id: 'modules',
  name: 'Modules',
  hint: 'Building blocks on a grid, chosen by register and level, turned to where it gets louder.',
  forms: [
    {
      id: 'construct',
      name: 'Construct',
      hint: 'The strongest moments get the largest blocks, and small ones fill in between.',
      marks: ['mark.size', 'mark.turn', 'mark.across', 'mark.down', 'mark.density', 'mark.opacity'],
      start: {
        params: { across: 6, largest: 4, share: 60, gap: 0, clear: 30, order: 50 },
        reading: { floor: 0.1, contrast: 1.2 },
      },
    },
    {
      id: 'towers',
      name: 'Towers',
      hint: 'One tower for each part of the music, as tall as that part is loud.',
      marks: ['mark.size', 'mark.turn', 'mark.across', 'mark.down', 'mark.density', 'mark.opacity'],
      start: {
        params: { across: 5, street: 14, gap: 3, height: 100 },
        reading: { floor: 0.1, contrast: 1.2 },
      },
    },
  ],
  params: [
    {
      id: 'across',
      label: 'Modules',
      min: 2,
      max: 24,
      step: 1,
      hint: 'Grid squares or towers on the short side of the frame.',
    },
    {
      id: 'largest',
      label: 'Largest',
      min: 1,
      max: 6,
      step: 1,
      hint: 'Size of the largest blocks, in grid squares.',
      forms: ['construct'],
    },
    {
      id: 'share',
      label: 'Large share',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much of the sheet the large blocks may take.',
      forms: ['construct'],
    },
    {
      id: 'gap',
      label: 'Gap',
      min: 0,
      max: 24,
      step: 0.5,
      hint: 'Bare paper around each block.',
      live: true,
    },
    {
      id: 'clear',
      label: 'Clearing',
      min: 0,
      max: 90,
      step: 1,
      unit: '%',
      hint: 'Leaves squares empty that are quieter than this.',
      forms: ['construct'],
      live: true,
    },
    {
      id: 'order',
      label: 'Weight',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Light blocks or heavy ones.',
      forms: ['construct'],
      live: true,
    },
    {
      id: 'height',
      label: 'Height',
      min: 10,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How high the loudest tower gets.',
      forms: ['towers'],
      live: true,
    },
    {
      id: 'street',
      label: 'Street',
      min: 0,
      max: 80,
      step: 1,
      unit: '%',
      hint: 'Open space between the towers.',
      forms: ['towers'],
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const shapes = perInk(() => new Shapes());
    if (input.form === 'towers') buildTowers(input, frame, shapes);
    else construct(input, frame, shapes);
    return toPage(shapes.layers(), input.box, input.unit);
  },
};

type Sink = ReturnType<typeof perInk<Shapes>>;

interface Spot {
  x: number;
  y: number;
  width: number;
  height: number;
  gap: number;
  /** Quarter turns. */
  turn: number;
}

/** Puts a block in its place. A block that would be thinner than its gap is left out. */
function set(shapes: Shapes, time: number, block: Block, spot: Spot): void {
  const { x, y, width, height, gap, turn } = spot;
  const [w, h] = [width - gap, height - gap];
  if (w < 1 || h < 1) return;
  for (const outline of block) {
    const points: number[] = [];
    for (const [px, py] of outline) {
      let [u, v] = [px, py];
      for (let i = 0; i < turn; i++) [u, v] = [1 - v, u];
      points.push(x + gap / 2 + u * w, y + gap / 2 + v * h);
    }
    shapes.add(time, points);
  }
}

/** Quarter turns that point the solid corner of a block to where it gets louder. */
function facing(grid: Grid, frame: Frame, x: number, y: number, reach: number): number {
  const heard = (dx: number, dy: number) =>
    grid.at(
      clamp(frame.time(x + dx * reach, y + dy * reach)),
      clamp(frame.pitch(x + dx * reach, y + dy * reach)),
    );
  // Block corners in the order quarter turns visit them, starting top left.
  const corners = [heard(-1, -1), heard(1, -1), heard(1, 1), heard(-1, 1)];
  return corners.indexOf(Math.max(...corners));
}

const register = (pitch: number) => (pitch < 0.34 ? 0 : pitch < 0.67 ? 1 : 2);

function construct(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const { columns, rows, width, height } = squares(frame, Math.round(get('across')));
  const grid = passage.grid(192, 48, reading, 0.008, 0.02);
  const taken = new Uint8Array(columns * rows);
  const cells = columns * rows;

  const put = (c: number, r: number, size: number) => {
    const [x, y] = [c * width, r * height];
    const [mx, my] = [x + (size * width) / 2, y + (size * height) / 2];
    const [time, pitch] = [frame.time(mx, my), frame.pitch(mx, my)];
    const level = grid.at(time, pitch);
    if (size === 1 && (level <= 0 || level < dial('clear', time) / 100)) return;
    const blocks = SETS[register(pitch)] as readonly Block[];
    const heavy = clamp(level + dial('order', time) / 100 - 0.5);
    const block = blocks[Math.min(blocks.length - 1, Math.floor(heavy * blocks.length))] as Block;
    const turn = facing(grid, frame, mx, my, size * Math.min(width, height));
    set(shapes.of(inkOf({ time, pitch, level })), time, block, {
      ...{ x, y, width: size * width, height: size * height },
      ...{ gap: dial('gap', time), turn },
    });
  };

  const most = Math.min(Math.round(get('largest')), columns, rows);
  let room = Math.floor((cells * get('share')) / 100);
  const strongest = passage.landmarks(48).sort((a, b) => b.strength - a.strength);
  strongest.forEach(({ time, pitch }, i) => {
    // The first ones are the largest, and each size comes about twice as often as the one above.
    const size = Math.max(2, most - Math.floor(Math.log2(i + 1.5)));
    if (most < 2 || size * size > room) return;
    const [x, y] = frame.place(time, pitch);
    const c = Math.max(0, Math.min(columns - size, Math.round(x / width - size / 2)));
    const r = Math.max(0, Math.min(rows - size, Math.round(y / height - size / 2)));
    for (let k = r; k < r + size; k++) {
      for (let j = c; j < c + size; j++) if (taken[k * columns + j]) return;
    }
    for (let k = r; k < r + size; k++) taken.fill(1, k * columns + c, k * columns + c + size);
    room -= size * size;
    put(c, r, size);
  });
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) if (!taken[r * columns + c]) put(c, r, 1);
  }
}

/** Blocks for a tower. The number is their height in widths, so that none is squashed. */
const LOW: Block = [arc(0.5, 1, 0.5, -QUARTER * 2, 0).map(([x, y]) => [x, y * 2 - 1] as Point)];
const BRIDGE: Block = [
  [
    [1, 0],
    [1, 1],
    ...arc(0.5, 1, 0.36, 0, -QUARTER * 2).map(([x, y]) => [x, y * 2 - 1] as Point),
    [0, 1],
    [0, 0],
  ],
];
const ROOF: Block = [
  [
    [0.5, 0],
    [1, 1],
    [0, 1],
  ],
];
const post = (from: number, to: number): Point[] => [
  [from, 0],
  [to, 0],
  [to, 1],
  [from, 1],
];
const PILLARS: Block = [post(0, 0.22), post(0.39, 0.61), post(0.78, 1)];
const MAST: Block = [post(0.42, 0.58)];
const TOWER: readonly (readonly [number, Block][])[] = [
  [
    [0.25, SQUARE],
    [0.5, BRIDGE],
    [0.5, SQUARE],
    [1, ARCH],
    [1, SQUARE],
  ],
  [
    [0.5, PILLARS],
    [0.5, LOW],
    [1, PIE],
    [1, LEAF],
    [1, DISC],
  ],
  [
    [0.5, MAST],
    [0.5, bars(3)],
    [0.5, ROOF],
    [1, bars(4)],
    [1, TRIANGLE],
  ],
];

function buildTowers(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const columns = squares(frame, Math.round(get('across'))).columns;
  const pitchOf = frame.width / columns;
  const width = pitchOf * (1 - get('street') / 100);
  const grid = passage.grid(columns, 24, reading, 0, 0.02);
  const loud = passage.loudness(columns);
  const [least, most] = [Math.min(...loud), Math.max(...loud)];
  const upright = (turn: number, height: number) => (height === 1 ? turn : 0);
  for (let c = 0; c < columns; c++) {
    const time = (c + 0.5) / columns;
    const own = loud[c] as number;
    // Steady music still gets a skyline, though a lower one than music that rises and falls.
    const share = own * lerp(1, 0.4, (most - own) / Math.max(0.12, most - least));
    const top = share * (dial('height', time) / 100) * frame.height;
    const x = (c + 0.5) * pitchOf - width / 2;
    let y = 0;
    for (let index = 0; index < 400; index++) {
      const pitch = clamp((y + width / 4) / Math.max(1, top));
      const level = grid.at(time, pitch);
      const blocks = TOWER[register(pitch)] as readonly [number, Block][];
      const [tall, block] = blocks[
        Math.min(blocks.length - 1, Math.floor(level * blocks.length))
      ] as [number, Block];
      const height = tall * width;
      if (y + height > top) break;
      set(shapes.of(inkOf({ time, pitch, level })), time, block, {
        ...{ x, y: frame.height - y - height, width, height },
        ...{ gap: dial('gap', time), turn: upright((index + c) % 4, tall) },
      });
      y += height;
    }
  }
}
