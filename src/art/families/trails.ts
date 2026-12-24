import { createRandom } from '../../audio/random.ts';
import { figuresOf } from '../figures.ts';
import { perInk, Shapes } from '../geometry.ts';
import { type Frame, frameOf, spreadPitch, toPage } from '../local.ts';
import { type ArtInput, clamp, ease, type Family, lerp, reader } from '../types.ts';

/** What is let go at an attack, and the way it drifts through the rest of the sound. */
export const trails: Family = {
  id: 'trails',
  name: 'Trails',
  hint: 'Attacks let something go. It drifts on through time and swerves where the music is loud.',
  forms: [
    {
      id: 'comets',
      name: 'Comets',
      hint: 'One heavy trail for each attack, as wide as it is strong. None runs into another.',
      marks: ['mark.density', 'mark.opacity'],
      start: {
        params: { trails: 170, length: 70, weight: 34, swerve: 62, gap: 5, taper: 72 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
    {
      id: 'plumes',
      name: 'Plumes',
      hint: 'Each strong attack bursts into fine hairs that the music then blows aside.',
      marks: ['mark.density', 'mark.opacity'],
      start: {
        params: { bursts: 8, trails: 130, length: 88, weight: 4.2, swerve: 60, taper: 85 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'bursts',
      label: 'Bursts',
      min: 1,
      max: 40,
      step: 1,
      hint: 'How many of the strongest attacks burst.',
      forms: ['plumes'],
    },
    {
      id: 'trails',
      label: 'Trails',
      min: 5,
      max: 400,
      step: 1,
      hint: 'How many are let go, in all or by the strongest burst.',
    },
    {
      id: 'length',
      label: 'Length',
      min: 5,
      max: 150,
      step: 1,
      unit: '%',
      hint: 'How far they get, against the short side of the frame.',
      live: true,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 1,
      max: 80,
      step: 0.2,
      hint: 'Width of the heaviest trail.',
      vary: 0.05,
      live: true,
    },
    {
      id: 'swerve',
      label: 'Swerve',
      min: -100,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far loud places turn them out of their way, and to which side.',
      vary: 0.2,
      live: true,
    },
    {
      id: 'gap',
      label: 'Gap',
      min: 1,
      max: 30,
      step: 0.5,
      hint: 'Paper that stays free around each trail.',
      forms: ['comets'],
    },
    {
      id: 'taper',
      label: 'Taper',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much of a trail thins out to its end.',
      vary: 0.1,
      live: true,
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const shapes = perInk(() => new Shapes());
    if (input.form === 'plumes') drawPlumes(input, frame, shapes);
    else drawComets(input, frame, shapes);
    return toPage(shapes.layers(), input.box, input.unit, frame);
  },
};

type Sink = ReturnType<typeof perInk<Shapes>>;

/** Which way something drifts at a place: on with time, and aside by how loud it is there. */
function drift({ passage, dial, reading }: ArtInput, frame: Frame) {
  const grid = passage.grid(64, 32, reading, 0.03, 0.07);
  const onward = frame.tall ? Math.PI / 2 : 0;
  // Up is towards the highs in a wide frame, and right in a tall one.
  return (x: number, y: number, time: number) => {
    const level = grid.at(clamp(frame.time(x, y)), clamp(frame.pitch(x, y)));
    return onward - (dial('swerve', time) / 100) * (level * 2.6 - 0.75) * 1.5;
  };
}

/** Width along a trail: a round head, then a long thinning tail. */
const swell = (share: number, taper: number, length: number, width: number) => {
  const head = Math.min(1, (share * length) / Math.max(1, width / 2));
  const tail = taper <= 0 ? 1 : Math.min(1, (1 - share) / taper);
  return Math.sqrt(1 - (1 - head) ** 2) * tail ** 0.8;
};

const inside = (frame: Frame, x: number, y: number, room: number) =>
  x >= room && y >= room && x <= frame.width - room && y <= frame.height - room;

function drawComets(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { passage, dial, ink: inkOf } = input;
  const get = reader(input.params);
  const random = createRandom(input.seed ^ 0x4c0e);
  const wanted = Math.round(get('trails'));
  const moments = passage.landmarks(160).sort((a, b) => b.strength - a.strength);
  if (!moments.length) return;
  const spread = spreadPitch(moments);
  const aim = drift(input, frame);
  const gap = get('gap');
  const step = 5;

  // Which trail has been where, in small cells, so that a new one can see it coming.
  const cell = 10;
  const [columns, rows] = [Math.ceil(frame.width / cell) + 1, Math.ceil(frame.height / cell) + 1];
  const taken: number[][] = Array.from({ length: columns * rows }, () => []);
  const free = (x: number, y: number, room: number) => {
    const reach = room + 42;
    const [c0, c1] = [Math.max(0, Math.floor((x - reach) / cell)), Math.floor((x + reach) / cell)];
    const [r0, r1] = [Math.max(0, Math.floor((y - reach) / cell)), Math.floor((y + reach) / cell)];
    for (let r = r0; r <= Math.min(rows - 1, r1); r++) {
      for (let c = c0; c <= Math.min(columns - 1, c1); c++) {
        const near = taken[r * columns + c] as number[];
        for (let i = 0; i < near.length; i += 3) {
          const [dx, dy] = [(near[i] as number) - x, (near[i + 1] as number) - y];
          if (Math.hypot(dx, dy) < room + (near[i + 2] as number)) return false;
        }
      }
    }
    return true;
  };

  let drawn = 0;
  for (let i = 0; drawn < wanted && i < wanted * 5; i++) {
    const moment = moments[i % moments.length] as (typeof moments)[number];
    const { time, strength } = moment;
    const round = Math.floor(i / moments.length);
    // The first trail of an attack starts where it sounds. Later ones are lighter and start around it.
    const scatter = round === 0 ? 0.04 : 0.09 + round * 0.09;
    const pitch = clamp(spread(moment.pitch) + (random() - 0.5) * scatter * 2);
    const start = clamp(time + (random() - 0.5) * scatter * 0.5);
    const [x0, y0] = frame.place(lerp(0.02, 0.9, start), lerp(0.05, 0.95, pitch));
    const rank = i / wanted;
    const width = Math.max(
      1.2,
      dial('weight', time) * lerp(1, 0.14, Math.min(1, rank * 1.4) ** 0.5) * lerp(0.6, 1, strength),
    );
    const length = (dial('length', time) / 100) * frame.short * lerp(1, 0.4, Math.min(1, rank));
    const xy: number[] = [];
    let [x, y] = [x0, y0];
    for (let far = 0; far <= length; far += step) {
      if (!inside(frame, x, y, width / 2) || !free(x, y, width / 2 + gap)) break;
      xy.push(x, y);
      const angle = aim(x, y, time);
      x += Math.cos(angle) * step;
      y += Math.sin(angle) * step;
    }
    // Stumps would look like dirt.
    if (xy.length / 2 < Math.max(12, (width * 5) / step)) continue;
    const count = xy.length / 2;
    const own = (count - 1) * step;
    const taper = dial('taper', time) / 100;
    const widths = Array.from({ length: count }, (_, k) =>
      Math.max(0.3, width * swell(k / (count - 1), taper, own, width)),
    );
    for (let k = 0; k < count; k++) {
      const [px, py] = [xy[k * 2] as number, xy[k * 2 + 1] as number];
      taken[Math.floor(py / cell) * columns + Math.floor(px / cell)]?.push(
        px,
        py,
        (widths[k] as number) / 2,
      );
    }
    shapes.of(inkOf({ time, pitch, level: clamp(1 - rank) })).ribbon(time, xy, widths);
    drawn++;
  }
}

function drawPlumes(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { passage, dial, ink: inkOf } = input;
  const get = reader(input.params);
  const random = createRandom(input.seed ^ 0x92e1);
  const aim = drift(input, frame);
  const bursts = figuresOf(passage, frame, get('bursts'), 1);
  const largest = Math.max(...bursts.map(({ radius }) => radius));
  const hairsOf = (size: number) => Math.max(6, Math.round(get('trails') * lerp(0.35, 1, size)));
  const reachOf = (radius: number, time: number) => (dial('length', time) / 100) * radius * 2.6;
  // Very many long hairs take longer steps, which keeps the drawing light enough to edit.
  const all = bursts.reduce(
    (sum, { radius, time }) => sum + hairsOf(radius / largest) * reachOf(radius, time),
    0,
  );
  const step = Math.max(6, frame.short / 90, all / 110_000);
  for (const { x: cx, y: cy, radius, time, pitch } of bursts) {
    const size = radius / largest;
    const count = hairsOf(size);
    const reach = reachOf(radius, time);
    const width = dial('weight', time) * lerp(0.7, 1, size);
    const taper = dial('taper', time) / 100;
    for (let i = 0; i < count; i++) {
      const out = ((i + random() * 0.6) / count) * Math.PI * 2;
      const long = reach * lerp(0.35, 1, random() ** 0.7);
      const steps = Math.max(4, Math.round(long / step));
      const hold = lerp(0.25, 0.6, random());
      const hole = reach * 0.035;
      let [x, y] = [cx + Math.cos(out) * hole, cy + Math.sin(out) * hole];
      const xy: number[] = [];
      for (let k = 0; k <= steps; k++) {
        if (!inside(frame, x, y, 0)) break;
        xy.push(x, y);
        // It leaves straight, and the drift takes over on the way.
        const wind = aim(x, y, time);
        const mix = ease(k / steps / (hold + 0.4)) * 0.92;
        const [dx, dy] = [
          lerp(Math.cos(out), Math.cos(wind), mix),
          lerp(Math.sin(out), Math.sin(wind), mix),
        ];
        const speed = Math.max(0.35, Math.hypot(dx, dy)) / Math.hypot(dx, dy || 1e-6);
        x += dx * speed * step;
        y += dy * speed * step;
      }
      const total = xy.length / 2;
      if (total < 3) continue;
      const heavy = width * lerp(0.35, 1, random());
      const widths = Array.from({ length: total }, (_, k) =>
        Math.max(0.25, heavy * swell(k / (total - 1), taper, long, heavy)),
      );
      shapes.of(inkOf({ time, pitch, level: size })).ribbon(time, xy, widths);
    }
  }
}
