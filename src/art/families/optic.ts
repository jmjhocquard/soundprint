import { between } from '../features.ts';
import { figuresOf } from '../figures.ts';
import { perInk, Shapes } from '../geometry.ts';
import { type Frame, frameOf, squares, toPage } from '../local.ts';
import { type ArtInput, clamp, type Family, lerp, reader } from '../types.ts';

const RIGHT = Math.PI / 2;

/** Hard-edged patterns that seem to move, bent where the music is loud. */
export const optic: Family = {
  id: 'optic',
  name: 'Optic',
  hint: 'A strict pattern, bent and broken where the strongest moments are.',
  forms: [
    {
      id: 'bulge',
      name: 'Bulge',
      hint: 'A chequered sheet with a dome at each strong moment, as wide as it is strong.',
      marks: ['mark.size', 'mark.turn', 'mark.density', 'mark.opacity'],
      start: {
        params: { across: 22, figures: 7, size: 100, depth: 92, weight: 100 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
    {
      id: 'nest',
      name: 'Nest',
      hint: 'Squares in squares that sink to where it gets louder, deeper and more twisted with level.',
      marks: ['mark.opacity'],
      start: {
        params: { across: 4, rings: 9, depth: 62, twist: 34, weight: 50 },
        reading: { floor: 0.08, contrast: 1 },
      },
    },
    {
      id: 'shift',
      name: 'Shift',
      hint: 'Stripes as heavy as each moment is loud. Strong moments are discs where they jump.',
      marks: ['mark.density', 'mark.opacity'],
      start: {
        params: { across: 46, figures: 5, size: 100, turn: 90, weight: 62 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'across',
      label: 'Density',
      min: 2,
      max: 80,
      step: 1,
      hint: 'Squares or stripes on the short side of the frame.',
    },
    {
      id: 'rings',
      label: 'Rings',
      min: 2,
      max: 20,
      step: 1,
      hint: 'Squares inside each other in the loudest places.',
      forms: ['nest'],
      live: true,
    },
    {
      id: 'figures',
      label: 'Figures',
      min: 1,
      max: 24,
      step: 1,
      hint: 'How many of the strongest moments bend the pattern.',
      forms: ['bulge', 'shift'],
      vary: 0.1,
    },
    {
      id: 'size',
      label: 'Size',
      min: 20,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Width of the figures, as a share of the room between them.',
      forms: ['bulge', 'shift'],
    },
    {
      id: 'depth',
      label: 'Depth',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far the pattern is bent.',
      forms: ['bulge', 'nest'],
      live: true,
    },
    {
      id: 'twist',
      label: 'Twist',
      min: -90,
      max: 90,
      step: 1,
      unit: '°',
      hint: 'Turns the squares on their way in, most where it is loud.',
      forms: ['nest'],
      live: true,
    },
    {
      id: 'turn',
      label: 'Turn',
      min: 0,
      max: 90,
      step: 1,
      unit: '°',
      hint: 'Turns the stripes in the discs. At 0 they only jump by half a step.',
      forms: ['shift'],
      vary: 0.2,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 10,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Ink against paper.',
      vary: 0.05,
      live: true,
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const draw = { bulge: drawBulge, nest: drawNest, shift: drawShift }[input.form] ?? drawBulge;
    return toPage(draw(input, frame), input.box, input.unit, frame);
  },
};

function drawBulge(input: ArtInput, frame: Frame) {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const { columns, rows, width, height } = squares(frame, Math.round(get('across')));
  const figures = figuresOf(input.passage, frame, get('figures'), get('size') / 100);
  const grid = passage.grid(128, 32, reading, 0.01, 0.03);
  const shapes = perInk(() => new Shapes());
  /** The front of a ball, seen from above: wide in the middle, crowded at the rim. */
  const bend = (x: number, y: number): [number, number] => {
    for (const figure of figures) {
      const [dx, dy] = [x - figure.x, y - figure.y];
      const far = Math.hypot(dx, dy) / figure.radius;
      if (far >= 1 || far === 0) continue;
      const depth = (dial('depth', figure.time) / 100) * lerp(0.75, 1, figure.strength);
      const scale = lerp(1, Math.sin(far * RIGHT) / far, depth);
      return [figure.x + dx * scale, figure.y + dy * scale];
    }
    return [x, y];
  };
  const near = (x: number, y: number) =>
    figures.some((f) => Math.hypot(x - f.x, y - f.y) < f.radius + width + height);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if ((r + c) % 2) continue;
      const [mx, my] = [(c + 0.5) * width, (r + 0.5) * height];
      const [time, pitch] = [frame.time(mx, my), frame.pitch(mx, my)];
      const level = grid.at(time, pitch);
      const share = dial('weight', time) / 100;
      const half = share * 0.5;
      const steps = near(mx, my) ? 6 : 1;
      const outline: number[] = [];
      for (const [ax, ay, bx, by] of [
        [-1, -1, 1, -1],
        [1, -1, 1, 1],
        [1, 1, -1, 1],
        [-1, 1, -1, -1],
      ] as const) {
        for (let s = 0; s < steps; s++) {
          const px = mx + lerp(ax, bx, s / steps) * half * width;
          const py = my + lerp(ay, by, s / steps) * half * height;
          outline.push(...bend(px, py));
        }
      }
      shapes.of(inkOf({ time, pitch, level })).add(time, outline);
    }
  }
  return shapes.layers();
}

function drawNest(input: ArtInput, frame: Frame) {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const { columns, rows, width, height } = squares(frame, Math.round(get('across')));
  const side = Math.min(width, height);
  const grid = passage.grid(128, 32, reading, 0.02, 0.05);
  const heard = (x: number, y: number) =>
    grid.at(clamp(frame.time(x, y)), clamp(frame.pitch(x, y)));
  // The rings are the holes of the squares around them, so every ink is one path.
  const shapes = perInk(() => new Shapes());
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const [mx, my] = [(c + 0.5) * width, (r + 0.5) * height];
      const [time, pitch, level] = [frame.time(mx, my), frame.pitch(mx, my), heard(mx, my)];
      const dx = heard(mx + width * 0.6, my) - heard(mx - width * 0.6, my);
      const dy = heard(mx, my + height * 0.6) - heard(mx, my - height * 0.6);
      const steep = Math.max(Math.abs(dx), Math.abs(dy), 0.12);
      const count = Math.max(
        1,
        Math.min(Math.floor(side / 5), Math.round(dial('rings', time) * lerp(0.3, 1, level))),
      );
      const depth = (dial('depth', time) / 100) * 0.8;
      const twist = ((dial('twist', time) * Math.PI) / 180) * level;
      const weight = dial('weight', time) / 100;
      const collector = shapes.of(inkOf({ time, pitch, level }));
      let [reach, last, lastTurn] = [1, 0, 0];
      for (let i = 0; i < count * 2; i++) {
        const t = (Math.floor(i / 2) + (i % 2 ? weight : 0)) / count;
        const turn = twist * t;
        const step = Math.abs(turn - lastTurn);
        // A turned square is wider, so it must shrink a little more to stay inside the last one.
        const room = (reach - (t - last) * depth) / (Math.cos(step) + Math.sin(step));
        reach = Math.min(1 - t, room);
        [last, lastTurn] = [t, turn];
        if (reach <= 0.012) break;
        const cx = mx + ((dx / steep) * depth * t * width) / 2;
        const cy = my + ((dy / steep) * depth * t * height) / 2;
        const [cos, sin] = [(Math.cos(turn) * reach) / 2, (Math.sin(turn) * reach) / 2];
        const [a, b] = [cos - sin, sin + cos];
        collector.add(time, [
          ...[cx - a * width, cy - b * height, cx + b * width, cy - a * height],
          ...[cx + a * width, cy + b * height, cx - b * width, cy + a * height],
        ]);
      }
    }
  }
  return shapes.layers({ compound: true });
}

/** Points across a stripe where its ends are measured, so that they follow the disc. */
const ENDS = 5;

function drawShift(input: ArtInput, frame: Frame) {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const stripes = Math.round(Math.min(get('across'), frame.short / 4) * (frame.long / frame.short));
  const step = frame.long / stripes;
  const figures = figuresOf(input.passage, frame, get('figures'), get('size') / 100).map(
    (figure) => ({
      ...figure,
      radius: Math.max(step * 1.5, figure.radius - step * 0.5),
    }),
  );
  const loud = between(passage.loudness(512, 0.004));
  const grid = passage.grid(256, 32, reading, 0.004, 0.02);
  const shapes = perInk(() => new Shapes());
  const thick = (time: number) =>
    step * (dial('weight', time) / 100) * lerp(0.16, 1, loud(time) ** 1.5);
  // Along is where a stripe runs, off is where the stripes follow each other.
  const page = (along: number, off: number): [number, number] =>
    frame.tall ? [along, off] : [off, along];

  const stripe = (off: number, width: number, end: (at: number) => [number, number]) => {
    const front: number[] = [];
    const back: number[] = [];
    let longest = 0;
    for (let i = 0; i < ENDS; i++) {
      const at = off + (i / (ENDS - 1) - 0.5) * width;
      const [from, to] = end(at);
      longest = Math.max(longest, to - from);
      front.push(...page(to, at));
      back.unshift(...page(from, at));
    }
    return longest > step * 0.2 ? [...front, ...back] : [];
  };

  for (let i = 0; i < stripes; i++) {
    const off = (i + 0.5) * step;
    const time = off / frame.long;
    const width = thick(time);
    const crossing = figures
      .map((f) => ({ ...f, along: frame.tall ? f.x : f.y, off: frame.tall ? f.y : f.x }))
      .filter((f) => Math.abs(f.off - off) - width / 2 < f.radius)
      .sort((a, b) => a.along - b.along);
    const half = (f: (typeof crossing)[number], at: number) =>
      Math.sqrt(Math.max(0, f.radius ** 2 - (at - f.off) ** 2));
    for (let gap = 0; gap <= crossing.length; gap++) {
      const [before, after] = [crossing[gap - 1], crossing[gap]];
      const outline = stripe(off, width, (at) => {
        const from = before ? Math.max(0, before.along + half(before, at)) : 0;
        const to = after ? Math.min(frame.short, after.along - half(after, at)) : frame.short;
        return [from, Math.max(from, to)];
      });
      if (!outline.length) continue;
      // The stripes are the ground, so they take the ink of the lows.
      shapes.of(inkOf({ time, pitch: 0, level: loud(time) })).add(time, outline);
    }
  }

  for (const figure of figures) {
    const angle = ((get('turn') * Math.PI) / 180) * (figure.pitch > 0.5 ? -1 : 1);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const own = frame.tall ? figure.y : figure.x;
    // Half a step off the stripes outside, so that even without a turn they do not line up.
    const phase = get('turn') < 0.5 ? (((own / step) % 1) + 1) % 1 : 0.5;
    const count = Math.ceil(figure.radius / step) + 1;
    const time = figure.time;
    const width = thick(time);
    const ink = inkOf({ time, pitch: figure.pitch, level: grid.at(time, figure.pitch) });
    for (let i = -count; i <= count; i++) {
      const off = (i + 1 - phase) * step;
      if (Math.abs(off) + width / 2 >= figure.radius) continue;
      const outline: number[] = [];
      for (const side of [1, -1]) {
        for (let k = 0; k < ENDS; k++) {
          const at = off + side * (k / (ENDS - 1) - 0.5) * width;
          const reach = side * Math.sqrt(figure.radius ** 2 - at ** 2);
          const [along, across] = [reach * cos - at * sin, reach * sin + at * cos];
          const [x, y] = page(along, across);
          outline.push(figure.x + x, figure.y + y);
        }
      }
      shapes.of(ink).add(time, outline);
    }
  }
  return shapes.layers();
}
