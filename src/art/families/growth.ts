import { createRandom } from '../../audio/random.ts';
import { perInk, Shapes } from '../geometry.ts';
import { loudParts } from '../levels.ts';
import { type Frame, frameOf, toPage } from '../local.ts';
import { cells, clip, clipToBox, extent, inset, type Outline, rectangle } from '../polygon.ts';
import { type ArtInput, clamp, type Family, lerp, reader } from '../types.ts';

/** Drawings that grow by a rule of plants, and take their food from the sound. */
export const growth: Family = {
  id: 'growth',
  name: 'Growth',
  hint: 'Plants that feed on the sound. They grow where it is heard, and stay thin or closed where it is not.',
  forms: [
    {
      id: 'roots',
      name: 'Roots',
      hint: 'Roots that grow from one side towards every place where it sounds, and thicken where many of them meet.',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { reach: 6, from: 0, detail: 88, thick: 62, tips: 16, bend: 45 },
        reading: { floor: 0.14, contrast: 1.3 },
      },
    },
    {
      id: 'bloom',
      name: 'Bloom',
      hint: 'A flower that opens from the first sound to the last. Each petal is a moment, as full as it is loud.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { petals: 230, turn: 137.5, open: 50, half: 50, least: 38, gap: 4 },
        reading: { floor: 0, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'detail',
      label: 'Detail',
      min: 10,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How finely the roots divide.',
      forms: ['roots'],
    },
    {
      id: 'reach',
      label: 'Reach',
      min: 2,
      max: 30,
      step: 1,
      hint: 'From how far a root is drawn to a sound. Far ones grow long and bare.',
      forms: ['roots'],
    },
    {
      id: 'from',
      label: 'Grow from',
      min: 0,
      max: 2,
      step: 1,
      names: ['Start', 'Middle', 'End'],
      hint: 'Where in the music the first root is.',
      forms: ['roots'],
    },
    {
      id: 'thick',
      label: 'Thickness',
      min: 5,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How thick the first root grows.',
      forms: ['roots'],
    },
    {
      id: 'tips',
      label: 'Tips',
      min: 4,
      max: 40,
      step: 1,
      hint: 'How thick the last ends are, in tenths of a line.',
      forms: ['roots'],
    },
    {
      id: 'bend',
      label: 'Wander',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far they stray on their way.',
      forms: ['roots'],
    },
    {
      id: 'petals',
      label: 'Petals',
      min: 40,
      max: 700,
      step: 1,
      hint: 'How many petals, and so into how many moments the sound is cut.',
      forms: ['bloom'],
    },
    {
      id: 'turn',
      label: 'Turn',
      min: 90,
      max: 180,
      step: 0.1,
      unit: '°',
      hint: 'From one petal to the next. Flowers use 137.5, and a little beside it makes spiral arms.',
      forms: ['bloom'],
      vary: 0.02,
    },
    {
      id: 'open',
      label: 'Opening',
      min: 20,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much larger the outer petals are than those in the middle.',
      forms: ['bloom'],
    },
    {
      id: 'half',
      label: 'Shade',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much of each petal is filled, from one edge on. The rest is lined.',
      forms: ['bloom'],
      live: ['bloom'],
    },
    {
      id: 'least',
      label: 'Smallest',
      min: 2,
      max: 80,
      step: 1,
      unit: '%',
      hint: 'Size of the quietest petal beside the loudest.',
      forms: ['bloom'],
      live: ['bloom'],
    },
    {
      id: 'gap',
      label: 'Paper',
      min: 0,
      max: 40,
      step: 1,
      unit: '%',
      hint: 'Paper left between one petal and the next.',
      forms: ['bloom'],
      vary: 0.1,
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const layers = input.form === 'roots' ? drawRoots(input, frame) : drawBloom(input, frame);
    return toPage(layers, input.box, input.unit, frame);
  },
};

const TAU = Math.PI * 2;

/**
 * Petals sit on a spiral with one fixed turn between them (Vogel, 1979). Each
 * is the leaf that fits into the room it has among its neighbours.
 */
function drawBloom(input: ArtInput, frame: Frame) {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const count = Math.round(get('petals'));
  const loud = loudParts(passage, count, reading);
  const tone = passage.whole.track(passage.map.centroid, count);
  const [cx, cy] = [frame.width / 2, frame.height / 2];
  const turn = (get('turn') / 360) * TAU;
  const power = lerp(0.5, 2.4, get('open') / 100);
  const far = Math.hypot(cx, cy) * 1.02;
  const points = Array.from({ length: count }, (_, i): [number, number] => {
    const r = far * ((i + 0.5) / count) ** power;
    const angle = i * turn - Math.PI / 2;
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  });
  const shapes = perInk(() => new Shapes());
  const box = { x: 0, y: 0, width: frame.width, height: frame.height };
  const area = rectangle(-far, -far, frame.width + far * 2, frame.height + far * 2);
  const gap = get('gap') / 100;
  cells(points, area).forEach((cell, i) => {
    if (cell.length < 6) return;
    const [x, y] = points[i] as [number, number];
    const time = (i + 0.5) / count;
    const level = loud[i] as number;
    const collector = shapes.of(inkOf({ time, pitch: tone[i] as number, level }));
    const long = Math.hypot(x - cx, y - cy) || 1;
    const [ux, uy] = [(x - cx) / long, (y - cy) / long];
    const [inner, outer] = extent(cell, ux, uy);
    const [left, right] = extent(cell, -uy, ux);
    const size = lerp(dial('least', time) / 100, 1, level);
    // Petals push against each other, but none lies on another.
    const room = inset(cell, Math.min(outer - inner, right - left) * gap * 0.5);
    if (room.length < 6) return;
    const at = ux * x + uy * y;
    const across = -uy * x + ux * y;
    // From its foot, where the flower holds it, to its tip.
    const foot = lerp(at, inner, 0.96);
    const tip = foot + (lerp(at, outer, 0.98) - foot) * size;
    const wide = Math.min(across - left, right - across) * size * 1.2;
    const point = (t: number, w: number): [number, number] => {
      const along = lerp(foot, tip, t);
      const beside = across + w * wide * Math.sin(Math.PI * t ** 0.95) ** 0.9;
      return [ux * along - uy * beside, uy * along + ux * beside];
    };
    const steps = Math.max(8, Math.min(30, Math.ceil((tip - foot) / 4)));
    const strip = (from: number, to: number) => {
      const outline: Outline = [];
      for (let s = 0; s <= steps; s++) outline.push(...point(s / steps, from));
      for (let s = steps - 1; s > 0; s--) outline.push(...point(s / steps, to));
      let kept = clipToBox(outline, box);
      for (let e = 0; e < room.length && kept.length >= 6; e += 2) {
        const [ax, ay] = [room[e] as number, room[e + 1] as number];
        const [bx, by] = [
          room[(e + 2) % room.length] as number,
          room[(e + 3) % room.length] as number,
        ];
        const side = (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0 ? 1 : -1;
        kept = clip(kept, ax, ay, -(by - ay) * side, (bx - ax) * side);
      }
      if (kept.length >= 6) collector.add(time, kept);
    };
    const filled = lerp(-1, 1, dial('half', time) / 100);
    if (filled > -0.98) strip(-1, filled);
    // The other part is lined, as in a woodcut.
    const rest = 1 - filled;
    const lines = Math.min(5, Math.floor((rest * wide) / 5));
    for (let l = 1; l <= lines; l++) {
      const middle = filled + (rest * l) / lines;
      const half = (rest / lines) * 0.2;
      strip(Math.min(1, middle - half * 2), Math.min(1, middle));
    }
  });
  return shapes.layers();
}

/** Places that pull on the roots, at most, and how many steps apart they are. */
const MOST_FOOD = 15_000;
const SPACING = 1.55;

interface Knot {
  x: number;
  y: number;
  before: number;
  /** How many ends feed on what passes through here. */
  load: number;
}

/**
 * Space colonization (Runions, Lane and Prusinkiewicz, 2007): places that
 * sound pull on the nearest root, which grows a step towards all that pull on
 * it. A place that was reached is used up.
 */
function drawRoots(input: ArtInput, frame: Frame) {
  const { passage, reading, ink: inkOf, seed } = input;
  const get = reader(input.params);
  const random = createRandom(seed ^ 0x6f0075);
  const grid = passage.whole.grid(256, 64, reading, 0.004, 0.02);
  const now = passage.grid(256, 64, reading, 0.004, 0.02);
  const detail = get('detail') / 100;
  // A large frame gets longer steps, not more of them.
  const step = Math.max(
    lerp(17, 6, detail) * Math.sqrt(frame.long / 1250),
    Math.sqrt((frame.width * frame.height) / MOST_FOOD) / SPACING,
  );
  const pull = step * get('reach');

  // More food where it is louder.
  const food: { x: number; y: number }[] = [];
  const spacing = step * SPACING;
  const columns = Math.floor(frame.width / spacing);
  const rows = Math.floor(frame.height / spacing);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const x = ((c + 0.1 + random() * 0.8) * frame.width) / columns;
      const y = ((r + 0.1 + random() * 0.8) * frame.height) / rows;
      const level = grid.at(frame.time(x, y), frame.pitch(x, y));
      if (level > 0.02 && random() < level * 1.5) food.push({ x, y });
    }
  }
  if (food.length === 0) return [];

  const from = Math.round(get('from')) / 2;
  const knots: Knot[] = [];
  const bins = new Map<number, number[]>();
  const size = pull;
  const across = Math.ceil(frame.width / size) + 2;
  const binOf = (x: number, y: number) =>
    (Math.floor(y / size) + 1) * across + Math.floor(x / size) + 1;
  const grow = (x: number, y: number, before: number) => {
    const index = knots.push({ x, y, before, load: 0 }) - 1;
    const bin = binOf(x, y);
    const list = bins.get(bin);
    if (list) list.push(index);
    else bins.set(bin, [index]);
    return index;
  };
  // The middle of what sounds near the side it grows from.
  const start = food.reduce(
    (best, { x, y }) => {
      const near = Math.exp(-Math.abs(frame.time(x, y) - from) * 12);
      return { pitch: best.pitch + frame.pitch(x, y) * near, near: best.near + near };
    },
    { pitch: 0, near: 1e-9 },
  );
  const [sx, sy] = frame.place(
    clamp(from, 0.004, 0.996),
    clamp(start.pitch / start.near, 0.05, 0.95),
  );
  let tip = grow(sx, sy, -1);

  let left = food;
  const nearest = (x: number, y: number): [number, number] => {
    const home = binOf(x, y);
    let [best, room] = [-1, pull * pull];
    for (const row of [-across, 0, across]) {
      for (let k = -1; k <= 1; k++) {
        for (const i of bins.get(home + row + k) ?? []) {
          const { x: kx, y: ky } = knots[i] as Knot;
          const far = (kx - x) ** 2 + (ky - y) ** 2;
          if (far < room) [best, room] = [i, far];
        }
      }
    }
    return [best, Math.sqrt(room)];
  };
  const wander = (get('bend') / 100) * 1.6;
  for (let round = 0; round < 900 && left.length > 0 && knots.length < 14_000; round++) {
    const pulls = new Map<number, [number, number]>();
    const rest: typeof food = [];
    for (const place of left) {
      const [near, far] = nearest(place.x, place.y);
      if (near >= 0 && far < step * 1.2) continue;
      rest.push(place);
      if (near < 0) continue;
      const { x, y } = knots[near] as Knot;
      const sum = pulls.get(near) ?? [0, 0];
      sum[0] += (place.x - x) / far;
      sum[1] += (place.y - y) / far;
      pulls.set(near, sum);
    }
    left = rest;
    const before = knots.length;
    for (const [i, [dx, dy]] of pulls) {
      const { x, y } = knots[i] as Knot;
      const long = Math.hypot(dx, dy);
      const angle = (long > 1e-6 ? Math.atan2(dy, dx) : random() * TAU) + (random() - 0.5) * wander;
      const nx = clamp(x + Math.cos(angle) * step, 2, frame.width - 2);
      const ny = clamp(y + Math.sin(angle) * step, 2, frame.height - 2);
      if (nearest(nx, ny)[1] > step * 0.35) tip = grow(nx, ny, i);
    }
    if (knots.length > before || left.length === 0) continue;
    // Silence lies between. The root crosses it to the closest place that sounds.
    let [goal, from_, room] = [left[0] as { x: number; y: number }, tip, Infinity];
    const sample = Math.max(1, Math.floor(knots.length / 300));
    const skip = Math.max(1, Math.floor(left.length / 400));
    for (let p = 0; p < left.length; p += skip) {
      const place = left[p] as { x: number; y: number };
      for (let i = 0; i < knots.length; i += sample) {
        const { x, y } = knots[i] as Knot;
        const far = Math.hypot(place.x - x, place.y - y);
        if (far < room) [goal, from_, room] = [place, i, far];
      }
    }
    const steps = Math.max(1, Math.ceil((room - pull * 0.9) / step));
    const { x, y } = knots[from_] as Knot;
    for (let s = 1; s <= steps; s++) {
      const t = (s * step) / Math.max(room, step);
      from_ = grow(lerp(x, goal.x, Math.min(1, t)), lerp(y, goal.y, Math.min(1, t)), from_);
    }
    tip = from_;
  }
  return thicken(input, frame, knots, now, inkOf);
}

/** Roots as outlines, each as thick as all that hangs on it asks for. */
function thicken(
  { params, passage }: ArtInput,
  frame: Frame,
  knots: Knot[],
  grid: { at(u: number, v: number): number },
  inkOf: ArtInput['ink'],
) {
  const get = reader(params);
  const children: number[][] = knots.map(() => []);
  for (let i = knots.length - 1; i >= 0; i--) {
    const knot = knots[i] as Knot;
    knot.load = Math.max(1, knot.load);
    if (knot.before < 0) continue;
    (knots[knot.before] as Knot).load += knot.load;
    (children[knot.before] as number[]).push(i);
  }
  const most = (knots[0] as Knot).load;
  const thin = get('tips') / 10;
  const heavy = (get('thick') / 100) * frame.short * 0.11;
  const widthOf = (load: number) =>
    thin + (heavy - thin) * ((load - 1) / Math.max(1, most - 1)) ** 0.62;
  const shapes = perInk(() => new Shapes());
  const sections = passage.whole.sections();
  const box = { x: 0, y: 0, width: frame.width, height: frame.height };
  // Each root runs on through its strongest child. The others begin at its middle.
  const stack = [{ at: 0, before: -1 }];
  while (stack.length > 0) {
    const next = stack.pop() as { at: number; before: number };
    const run: number[] = next.before >= 0 ? [next.before] : [];
    let at: number | undefined = next.at;
    while (at !== undefined) {
      run.push(at);
      const all: number[] = [...(children[at] as number[])].sort(
        (a, b) => (knots[b] as Knot).load - (knots[a] as Knot).load || a - b,
      );
      for (const other of all.slice(1)) stack.push({ at: other, before: at });
      at = all[0];
    }
    // One step to the side is a thorn, not a root.
    if (run.length < (next.before >= 0 ? 4 : 2)) continue;
    const xy = run.flatMap((i) => [(knots[i] as Knot).x, (knots[i] as Knot).y]);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 2; i < xy.length - 2; i++) {
        xy[i] = ((xy[i - 2] as number) + (xy[i] as number) * 2 + (xy[i + 2] as number)) / 4;
      }
    }
    const own = (knots[next.at] as Knot).load;
    const widths = run.map((i, k) => {
      const width = widthOf(Math.min(own, (knots[i] as Knot).load));
      return k === run.length - 1 ? width * 0.4 : width;
    });
    // Cut into pieces, so that each is heard at its time and prints in its ink.
    const markAt = (k: number) => {
      const [x, y] = [xy[k * 2] as number, xy[k * 2 + 1] as number];
      const [time, pitch] = [clamp(frame.time(x, y)), clamp(frame.pitch(x, y))];
      return { time, pitch, level: grid.at(time, pitch), part: passage.sectionAt(time, sections) };
    };
    for (let k = 0; k < run.length - 1; ) {
      const mark = markAt(k + (run.length - 1 - k > 1 ? 1 : 0));
      const ink = inkOf(mark);
      let end = k + 1;
      while (end < run.length - 1 && end - k < 14 && inkOf(markAt(end)) === ink) end++;
      const piece = new Shapes();
      piece.ribbon(mark.time, xy, widths, k, end);
      const { points } = piece.layer(0);
      const kept = clipToBox([...points], box);
      if (kept.length >= 6) shapes.of(ink).add(mark.time, kept);
      k = end;
    }
  }
  return shapes.layers();
}
