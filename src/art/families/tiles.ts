import { perInk, Shapes } from '../geometry.ts';
import { type Frame, frameOf, spreadPitch, squares, toPage } from '../local.ts';
import { type ArtInput, clamp, type Family, lerp, reader } from '../types.ts';

const QUARTER = Math.PI / 2;

/** Square tiles of several sizes, whose fans open towards the sound and join into large figures. */
export const tiles: Family = {
  id: 'tiles',
  name: 'Tiles',
  hint: 'Square tiles that split where much happens and turn towards the sound, so that their lines join up.',
  forms: [
    {
      id: 'fans',
      name: 'Fans',
      hint: 'Large fans where the sound rests, small ones where much happens. Each opens from its loudest corner.',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { across: 3, split: 50, lines: 5, weight: 78, thin: 16, clear: 16 },
        reading: { floor: 0.05, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'across',
      label: 'Tiles',
      min: 3,
      max: 40,
      step: 1,
      hint: 'Tiles on the short side of the frame.',
    },
    {
      id: 'lines',
      label: 'Lines',
      min: 2,
      max: 14,
      step: 1,
      hint: 'Lines in each fan.',
    },
    {
      id: 'split',
      label: 'Splitting',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How readily a tile falls apart into four where there are many attacks.',
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 5,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Heaviest line, as a share of the room it has.',
      live: true,
    },
    {
      id: 'thin',
      label: 'Quiet weight',
      min: 1,
      max: 60,
      step: 1,
      unit: '%',
      hint: 'What is left of a line where nothing sounds.',
      live: true,
    },
    {
      id: 'clear',
      label: 'Clearing',
      min: 0,
      max: 90,
      step: 1,
      unit: '%',
      hint: 'Leaves out tiles quieter than this.',
      live: true,
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    return toPage(drawFans(input, frame), input.box, input.unit, frame);
  },
};

function listen({ passage, reading }: ArtInput, frame: Frame, side: number) {
  const blur = side / frame.long;
  const grid = passage.grid(256, 64, reading, blur * 0.4, (side / frame.short) * 0.3);
  return (x: number, y: number) => grid.at(clamp(frame.time(x, y)), clamp(frame.pitch(x, y)));
}

interface Tile {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Halves tiles both ways, up to twice, where many attacks fall. Their sizes stay 4 to 2 to 1. */
function splitTiles({ passage, params }: ArtInput, frame: Frame): Tile[] {
  const get = reader(params);
  const { columns, rows, width, height } = squares(frame, Math.round(get('across')));
  const moments = passage.landmarks(160);
  const spread = spreadPitch(moments);
  const spots = moments.map(({ time, pitch, strength }) => {
    const [x, y] = frame.place(clamp(time, 0, 0.999), lerp(0.02, 0.98, spread(pitch)));
    return { x, y, strength };
  });
  const all = spots.reduce((sum, { strength }) => sum + strength, 0);
  // A tile is busy when it holds more than its even share of what happens on the sheet.
  const even = all / (columns * rows);
  const limit = get('split') <= 0 ? Infinity : even * 4 * (1 - get('split') / 100) ** 1.5;
  const tiles: Tile[] = [];
  const visit = (tile: Tile, depth: number) => {
    const { x, y } = tile;
    const [w, h] = [tile.width / 2, tile.height / 2];
    let inside = 0;
    for (const spot of spots) {
      if (spot.x < x || spot.y < y || spot.x >= x + w * 2 || spot.y >= y + h * 2) continue;
      inside += spot.strength;
    }
    if (depth === 2 || Math.min(w, h) < 20 || inside * (1 + depth * 0.5) <= limit) {
      tiles.push(tile);
      return;
    }
    for (const [dx, dy] of [
      [0, 0],
      [w, 0],
      [0, h],
      [w, h],
    ] as const) {
      visit({ x: x + dx, y: y + dy, width: w, height: h }, depth + 1);
    }
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) visit({ x: c * width, y: r * height, width, height }, 0);
  }
  return tiles;
}

function drawFans(input: ArtInput, frame: Frame) {
  const { dial, ink: inkOf } = input;
  const get = reader(input.params);
  const shapes = perInk(() => new Shapes());
  const heard = listen(input, frame, frame.short / 24);
  const drawn = splitTiles(input, frame).map((tile) => {
    const { x, y, width, height } = tile;
    const [mx, my] = [x + width / 2, y + height / 2];
    const corners: [number, number][] = [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ];
    const levels = corners.map(([cx, cy]) => heard(lerp(cx, mx, 0.3), lerp(cy, my, 0.3)));
    const level = (levels.reduce((sum, value) => sum + value, 0) + heard(mx, my) * 2) / 6;
    return { ...tile, corners, levels, level };
  });
  // Tiles are quiet or loud against each other, so some always stay.
  const loudest = Math.max(1e-6, ...drawn.map(({ level }) => level));
  for (const { x, y, width, height, corners, levels, level } of drawn) {
    const side = Math.min(width, height);
    const [mx, my] = [x + width / 2, y + height / 2];
    const [time, pitch] = [frame.time(mx, my), frame.pitch(mx, my)];
    if (level <= 0 || level < loudest * (dial('clear', time) / 100)) continue;
    const front = levels.indexOf(Math.max(...levels));
    const [cx, cy] = corners[front] as [number, number];
    const count = Math.max(1, Math.min(Math.round(get('lines')), Math.floor(side / 4)));
    const heavy = dial('weight', time) / 100;
    const share = heavy * lerp(dial('thin', time) / 100, 1, Math.min(1, level * 1.25));
    const collector = shapes.of(inkOf({ time, pitch, level }));
    const steps = Math.max(5, Math.ceil(side / 9));
    for (let i = 0; i < count; i++) {
      // The outer edges lie on the tile's own sides, so fans that share a side meet.
      const outer = (i + 1) / count;
      const inner = outer - share / count;
      const outline: number[] = [];
      for (let s = 0; s <= steps; s++) {
        const angle = (front + s / steps) * QUARTER;
        outline.push(cx + Math.cos(angle) * outer * width, cy + Math.sin(angle) * outer * height);
      }
      if (inner * side < 0.5) outline.push(cx, cy);
      else {
        for (let s = steps; s >= 0; s--) {
          const angle = (front + s / steps) * QUARTER;
          outline.push(cx + Math.cos(angle) * inner * width, cy + Math.sin(angle) * inner * height);
        }
      }
      collector.add(time, outline);
    }
  }
  return shapes.layers();
}
