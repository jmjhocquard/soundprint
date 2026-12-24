import { cutsOf, meanOf } from '../cuts.ts';
import { FEATURES } from '../features.ts';
import { perInk, Shapes } from '../geometry.ts';
import { loudParts } from '../levels.ts';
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
      id: 'stack',
      name: 'Stack',
      hint: 'The music piled up from the ground. Blocks end where strong moments are, are wide where it is loud and lean to the louder side.',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { across: 11, stacks: 1, waist: 78, lean: 60, gap: 5, order: 50 },
        reading: { floor: 0.05, contrast: 1.2 },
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
      hint: 'Grid squares on the short side of the frame, or blocks in a stack.',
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
      live: true,
    },
    {
      id: 'stacks',
      label: 'Stacks',
      min: 1,
      max: 10,
      step: 1,
      hint: 'Stacks on an upright sheet. A wide one gets more of them.',
      forms: ['stack'],
    },
    {
      id: 'waist',
      label: 'Waist',
      min: 0,
      max: 95,
      step: 1,
      unit: '%',
      hint: 'How much narrower the quiet blocks are.',
      forms: ['stack'],
      live: true,
    },
    {
      id: 'lean',
      label: 'Lean',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far blocks slide to the side of the louder channel. Mono stands straight.',
      forms: ['stack'],
      live: true,
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const shapes = perInk(() => new Shapes());
    if (input.form === 'stack') pile(input, frame, shapes);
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

  let count = 0;

  const put = (c: number, r: number, size: number, always = size > 1) => {
    const [x, y] = [c * width, r * height];
    const [mx, my] = [x + (size * width) / 2, y + (size * height) / 2];
    const [time, pitch] = [frame.time(mx, my), frame.pitch(mx, my)];
    const level = grid.at(time, pitch);
    if (!always && (level <= 0 || level < dial('clear', time) / 100)) return;
    count++;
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
  const [first] = strongest;
  if (count || !first) return;
  // Few modules can all miss a short sound. The one where it is strongest stays.
  const [x, y] = frame.place(first.time, first.pitch);
  put(
    Math.min(columns - 1, Math.floor(x / width)),
    Math.min(rows - 1, Math.floor(y / height)),
    1,
    true,
  );
}

/** A block for a stack, in a space `w` wide and `h` high. `top` is how wide the next one is. */
type Solid = (w: number, h: number, top: number) => Point[][];

const box = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
const slab: Solid = (w, h) => [box(0, 0, w, h)];
const arch: Solid = (w, h) => {
  const r = Math.min(w * 0.3, h * 0.72);
  return [[[w, h], ...arc(w / 2, h, r, 0, -QUARTER * 2), [0, h], [0, 0], [w, 0]]];
};
const dome: Solid = (w, h) => {
  const r = Math.min(w / 2, h);
  return [
    [...arc(r, r, r, QUARTER * 2, QUARTER * 3), ...arc(w - r, r, r, -QUARTER, 0), [w, h], [0, h]],
  ];
};
const flip = (solid: Solid): Solid => {
  return (w, h, top) => solid(w, h, top).map((ring) => ring.map(([x, y]) => [x, h - y] as Point));
};
/** As many balls as fit side by side, or on top of each other in a narrow block. */
const balls: Solid = (w, h) => {
  const [long, size] = [Math.max(w, h), Math.min(w, h)];
  const count = Math.max(1, Math.floor(long / size + 0.02));
  const step = count > 1 ? (long - size) / (count - 1) : 0;
  return Array.from({ length: count }, (_, i) => {
    const at = count > 1 ? size / 2 + i * step : long / 2;
    const [x, y] = w >= h ? [at, h / 2] : [w / 2, at];
    return arc(x, y, size / 2, 0, QUARTER * 4).slice(0, -1);
  });
};
/** Drawn in at the sides by two half circles. */
const spool: Solid = (w, h) => {
  const r = Math.min(h / 2, w * 0.42);
  const lip = h / 2 - r;
  return [
    [
      ...([
        [0, 0],
        [w, 0],
      ] as Point[]),
      ...arc(w, lip + r, r, -QUARTER, -QUARTER * 3),
      ...([
        [w, h],
        [0, h],
      ] as Point[]),
      ...arc(0, lip + r, r, QUARTER, -QUARTER),
    ],
  ];
};
const taper: Solid = (w, h, top) => {
  const t = Math.min(w, top) * 0.5;
  return [
    [
      [w / 2 - t, 0],
      [w / 2 + t, 0],
      [w, h],
      [0, h],
    ],
  ];
};
const plates: Solid = (w, h) => {
  const count = Math.max(2, Math.round(h / 13));
  const thick = h / (count * 2 - 1);
  return Array.from({ length: count }, (_, i) => box(0, i * 2 * thick, w, thick));
};
const flutes: Solid = (w, h) => {
  const count = Math.max(2, Math.round(w / 17));
  const thick = w / (count * 2 - 1);
  return Array.from({ length: count }, (_, i) => box(i * 2 * thick, 0, thick, h));
};
const steps: Solid = (w, h) =>
  [0.34, 0.67, 1].map((share, i) => box((w * (1 - share)) / 2, (i * h) / 3, w * share, h / 3));

/** From light to heavy, for each register, as with the blocks on the grid. */
const SOLIDS: readonly (readonly Solid[])[] = [
  [spool, flip(dome), dome, arch, slab],
  [balls, spool, flip(dome), balls, dome],
  [plates, flutes, taper, plates, steps],
];

function pile(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const stacks = Math.max(1, Math.round((get('stacks') * frame.width) / frame.height / 0.75));
  const count = Math.round(get('across')) * stacks;
  const cuts = cutsOf(passage, count);
  const parts = 512;
  const loud = loudParts(passage, parts, reading);
  const bright = FEATURES.brightness.read(passage);
  const balance = passage.track(passage.map.balance, parts, 0.01);
  const widest = balance.reduce((most, value) => Math.max(most, Math.abs(value)), 0.2);
  const at = (track: Float32Array) => (time: number) =>
    track[Math.min(parts - 1, Math.floor(time * parts))] as number;

  const blocks = cuts.slice(1).map((to, i) => {
    const from = cuts[i] as number;
    const time = (from + to) / 2;
    return {
      time,
      // Long parts are tall, though not so tall that nothing else has room.
      tall: (to - from) ** 0.8,
      level: meanOf(at(loud), from, to),
      pitch: meanOf(bright, from, to),
      side: meanOf(at(balance), from, to) / widest,
    };
  });
  const slot = frame.width / stacks;
  const room = slot * (stacks > 1 ? 0.84 : 0.8);
  const per = Math.ceil(blocks.length / stacks);
  for (let s = 0; s < stacks; s++) {
    const own = blocks.slice(s * per, (s + 1) * per);
    const total = own.reduce((sum, { tall }) => sum + tall, 0);
    const levels = own.reduce((sum, { level }) => sum + level, 0) / Math.max(1, own.length);
    // Side by side, the louder stack is the taller one.
    const high = frame.height * (stacks > 1 ? lerp(0.62, 1, levels) : 1);
    const wide = own.map(
      ({ level, time }) => room * lerp(1 - dial('waist', time) / 100, 1, level) * 0.98,
    );
    let floor = frame.height;
    let last: Solid | null = null;
    let middle = (s + 0.5) * slot;
    own.forEach(({ time, pitch, level, tall, side }, i) => {
      const [w, h] = [wide[i] as number, (tall / total) * high];
      const [gap, top] = [dial('gap', time), wide[i + 1] ?? (wide[i] as number) * 0.4];
      // It may slide, but never so far that it would fall off the one below.
      const below = wide[i - 1] ?? w;
      const shift = side * (dial('lean', time) / 100) * Math.max(w, below) * 0.42;
      const free = (slot - w) / 2;
      middle = (s + 0.5) * slot + clamp(shift, -free, free);
      const set = SOLIDS[register(pitch)] as readonly Solid[];
      const heavy = clamp(level + dial('order', time) / 100 - 0.5);
      let pick = Math.min(set.length - 1, Math.floor(heavy * set.length));
      if (set[pick] === last) pick = (pick + 1) % set.length;
      const solid = set[pick] as Solid;
      last = solid;
      const [left, up] = [middle - w / 2, floor - h];
      floor = up;
      const inner = h - gap;
      if (inner < 1.5 || w < 1.5) return;
      const collector = shapes.of(inkOf({ time, pitch, level }));
      for (const ring of solid(w, inner, top)) {
        collector.add(
          time,
          ring.flatMap(([x, y]) => [left + x, up + y + gap]),
        );
      }
    });
  }
}
