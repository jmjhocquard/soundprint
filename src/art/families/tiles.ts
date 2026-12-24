import { perInk, Shapes } from '../geometry.ts';
import { type Frame, frameOf, squares, toPage } from '../local.ts';
import { type ArtInput, clamp, type Family, lerp, reader } from '../types.ts';

const QUARTER = Math.PI / 2;

/** Square tiles whose turn follows the sound, so that their lines join into large figures. */
export const tiles: Family = {
  id: 'tiles',
  name: 'Tiles',
  hint: 'Square tiles turned by the sound, so that their lines join up into large figures.',
  forms: [
    {
      id: 'paths',
      name: 'Paths',
      hint: 'Two bends on each tile, thick where it is loud. Quiet places close into rings.',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { across: 13, weight: 66, thin: 10, order: 62, clear: 0 },
        reading: { floor: 0.05, contrast: 1.4 },
      },
    },
    {
      id: 'fans',
      name: 'Fans',
      hint: 'Each tile is a fan that opens from its loudest corner.',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { across: 7, lines: 7, weight: 70, thin: 10, clear: 0 },
        reading: { floor: 0.05, contrast: 1.4 },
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
      forms: ['fans'],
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
      id: 'order',
      label: 'Turning',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much of the sheet leaves the rings for long waves, loudest first.',
      forms: ['paths'],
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
    const layers = input.form === 'paths' ? drawPaths(input, frame) : drawFans(input, frame);
    return toPage(layers, input.box, input.unit, frame);
  },
};

function listen({ passage, reading }: ArtInput, frame: Frame, side: number) {
  const blur = side / frame.long;
  const grid = passage.grid(256, 64, reading, blur * 0.4, (side / frame.short) * 0.3);
  return (x: number, y: number) => grid.at(clamp(frame.time(x, y)), clamp(frame.pitch(x, y)));
}

/** The tile with two bends is Smith's (1987), after the tiles of Truchet (1704). */
function drawPaths(input: ArtInput, frame: Frame) {
  const { dial, ink: inkOf } = input;
  const get = reader(input.params);
  const { columns, rows, width, height } = squares(frame, Math.round(get('across')));
  const side = Math.min(width, height);
  const heard = listen(input, frame, side);
  const shapes = perInk(() => new Shapes());
  const thick = (x: number, y: number) => {
    const time = clamp(frame.time(x, y));
    const [low, high] = [dial('thin', time) / 100, dial('weight', time) / 100];
    return side * high * lerp(low, 1, heard(x, y));
  };
  const wide = input.passage.grid(32, 16, input.reading, 0.05, 0.08);
  const slopeAt = (x: number, y: number) => {
    const read = (dx: number, dy: number) =>
      wide.at(clamp(frame.time(x + dx, y + dy)), clamp(frame.pitch(x + dx, y + dy)));
    const far = frame.short * 0.12;
    return (read(far, 0) - read(-far, 0)) * (read(0, far) - read(0, -far));
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const [x, y] = [c * width, r * height];
      const [mx, my] = [x + width / 2, y + height / 2];
      const [time, pitch, level] = [frame.time(mx, my), frame.pitch(mx, my), heard(mx, my)];
      if (level < dial('clear', time) / 100) continue;
      // Tiles in turn close into rings. Tiles turned alike make long waves, which follow the
      // slope of the sound at large, so that whole loud regions run the same way.
      const regular = (c + r) % 2 === 0;
      const turned = level > 1 - dial('order', time) / 100 ? slopeAt(mx, my) < 0 : regular;
      const corners: [number, number, number][] = turned
        ? [
            [x, y, 0],
            [x + width, y + height, 2],
          ]
        : [
            [x + width, y, 1],
            [x, y + height, 3],
          ];
      const ink = inkOf({ time, pitch, level });
      for (const [cx, cy, quarter] of corners) {
        const xy: number[] = [];
        const widths: number[] = [];
        const from = quarter * QUARTER;
        const ends = [0, 1].map((end) => {
          const angle = from + end * QUARTER;
          return thick(cx + (Math.cos(angle) * width) / 2, cy + (Math.sin(angle) * height) / 2);
        }) as [number, number];
        for (let s = 0; s <= 10; s++) {
          // A hair longer than the tile, so that no seam shows where two bends meet.
          const angle = from + QUARTER / 2 + ((s - 5) / 10) * (QUARTER + 2 / side);
          xy.push(cx + (Math.cos(angle) * width) / 2, cy + (Math.sin(angle) * height) / 2);
          widths.push(Math.max(0.5, lerp(ends[0], ends[1], s / 10)));
        }
        shapes.of(ink).ribbon(time, xy, widths);
      }
    }
  }
  return shapes.layers();
}

function drawFans(input: ArtInput, frame: Frame) {
  const { dial, ink: inkOf } = input;
  const get = reader(input.params);
  const { columns, rows, width, height } = squares(frame, Math.round(get('across')));
  const heard = listen(input, frame, Math.min(width, height));
  const count = Math.round(Math.min(get('lines'), Math.max(1, Math.min(width, height) / 5)));
  const step = Math.min(width, height) / count;
  const shapes = perInk(() => new Shapes());
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const [x, y] = [c * width, r * height];
      const [mx, my] = [x + width / 2, y + height / 2];
      const [time, pitch, level] = [frame.time(mx, my), frame.pitch(mx, my), heard(mx, my)];
      if (level < dial('clear', time) / 100) continue;
      const corners: [number, number][] = [
        [x, y],
        [x + width, y],
        [x + width, y + height],
        [x, y + height],
      ];
      const levels = corners.map(([cx, cy]) => heard(cx, cy));
      const front = levels.indexOf(Math.max(...levels));
      const collector = shapes.of(inkOf({ time, pitch, level }));

      /** One arc about a corner. Its weight follows the sound on the way. */
      const bend = (corner: number, radius: number, from: number, to: number) => {
        const [cx, cy] = corners[corner] as [number, number];
        const steps = Math.max(2, Math.ceil(((to - from) * radius * count * step) / 9));
        const xy: number[] = [];
        const widths: number[] = [];
        for (let s = 0; s <= steps; s++) {
          const angle = (corner + lerp(from, to, s / steps)) * QUARTER;
          const px = cx + Math.cos(angle) * radius * width;
          const py = cy + Math.sin(angle) * radius * height;
          const at = clamp(frame.time(px, py));
          const share = lerp(dial('thin', at) / 100, 1, heard(px, py));
          xy.push(px, py);
          widths.push(Math.max(0.4, step * (dial('weight', at) / 100) * share));
        }
        collector.ribbon(time, xy, widths);
      };

      for (let i = 0; i < count; i++) {
        const radius = (i + 0.5) / count;
        // A hair longer than the tile, so that no seam shows where two arcs meet.
        const over = Math.min(0.05, 0.4 / (radius * step * count));
        bend(front, radius, -over, 1 + over);
        // Of the fan behind, only what comes out from under the one in front.
        const cos = (radius * radius + 1) / (2 * Math.SQRT2 * radius);
        const half = cos < 1 ? Math.acos(cos) / QUARTER : 0;
        const back = (front + 2) % 4;
        if (half === 0) bend(back, radius, -over, 1 + over);
        else if (half < 0.5) {
          bend(back, radius, -over, 0.5 - half);
          bend(back, radius, 0.5 + half, 1 + over);
        }
      }
    }
  }
  return shapes.layers();
}
