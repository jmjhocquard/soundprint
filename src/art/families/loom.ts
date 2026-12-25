import { cutsOf } from '../cuts.ts';
import { type InkIndex, perInk, Shapes } from '../geometry.ts';
import { loudParts } from '../levels.ts';
import { type Frame, frameOf, squares, toPage } from '../local.ts';
import { type ArtInput, clamp, type Family, lerp, reader } from '../types.ts';

/** Threads and bands that really pass over and under each other. */
export const loom: Family = {
  id: 'loom',
  name: 'Loom',
  hint: 'Threads for moments and threads for pitches. Where a pitch sounds, its moment comes to the front.',
  forms: [
    {
      id: 'cloth',
      name: 'Cloth',
      hint: 'A wall hanging in fields, cut where the music changes. Each field has its own weave, from bare threads where it is quiet to solid cloth where it is loud.',
      moves: 'levels',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { threads: 48, fields: 5, weight: 100, gap: 1.6, taper: 12, fringe: 60 },
        reading: { floor: 0.06, contrast: 1 },
      },
    },
    {
      id: 'knot',
      name: 'Knot',
      hint: 'A band knotted where there is sound. It turns back where it gets quiet, and closes round the paper that silence leaves.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { threads: 7, weight: 60, gap: 3.5, taper: 45, open: 30, clear: 34 },
        reading: { floor: 0.06, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'threads',
      label: 'Threads',
      min: 3,
      max: 80,
      step: 1,
      hint: 'Threads or knots on the short side of the frame.',
    },
    {
      id: 'fields',
      label: 'Fields',
      min: 1,
      max: 12,
      step: 1,
      hint: 'Fields side by side, each with a weave of its own.',
      forms: ['cloth'],
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 10,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Widest thread, as a share of the room it has.',
      vary: 0.08,
      live: true,
    },
    {
      id: 'gap',
      label: 'Gap',
      min: 0.5,
      max: 12,
      step: 0.1,
      hint: 'Bare paper where a thread goes under another.',
      vary: 0.06,
      live: true,
    },
    {
      id: 'taper',
      label: 'Range',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much thinner threads are where it is quiet.',
      live: true,
    },
    {
      id: 'fringe',
      label: 'Fringe',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Loose ends around the cloth, longest where it is loud.',
      forms: ['cloth'],
    },
    {
      id: 'open',
      label: 'Openness',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Share of the crossings that turn back, quietest first.',
      forms: ['knot'],
      live: true,
    },
    {
      id: 'clear',
      label: 'Clearing',
      min: 0,
      max: 85,
      step: 1,
      unit: '%',
      hint: 'Leaves the paper bare where it is quieter than this, measured from the loudest place.',
      forms: ['knot'],
      live: true,
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const shapes = perInk(() => new Shapes());
    if (input.form === 'knot') tieKnot(input, frame, shapes);
    else weave(input, frame, shapes);
    return toPage(shapes.layers(), input.box, input.unit, frame);
  },
};

type Sink = ReturnType<typeof perInk<Shapes>>;

/**
 * The weaves of a wall hanging, from quiet to loud. In a double cloth a thread
 * can also pass to the back, where it is not seen at all. Widths are shares of
 * the room a thread has, 0 for one that is at the back.
 */
interface Weave {
  /** Width of the threads of time. */
  moment: (t: number) => number;
  /** Width of the threads of pitch. */
  pitch: (p: number) => number;
  /** Whether the thread of time lies on top where both are seen. */
  over: (t: number, p: number) => boolean;
  /** Where the thread of time dips for a moment and leaves a hole. */
  holes?: (t: number, p: number) => boolean;
}
const WEAVES: readonly Weave[] = [
  { moment: () => 0, pitch: () => 0.2, over: () => false },
  {
    moment: (t) => (t % 4 === 0 ? 0.42 : 0),
    pitch: () => 0.34,
    over: (t, p) => (t / 4 + p) % 2 < 1,
  },
  { moment: () => 0.62, pitch: () => 0.62, over: (t, p) => (t + p) % 2 === 0 },
  { moment: () => 0.52, pitch: () => 0, over: () => true },
  { moment: () => 1, pitch: () => 0, over: () => true, holes: (t, p) => (t * 3 + p) % 8 === 0 },
  { moment: () => 1, pitch: () => 0, over: () => true },
];

function weave(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const fringe = (get('fringe') / 100) * frame.short * 0.1;
  const [width, height] = [frame.width - fringe * 2, frame.height - fringe * 2];
  const count = Math.min(get('threads'), Math.floor(Math.min(width, height) / 6));
  const side = Math.min(width, height) / count;
  // Moments follow each other along the time side, pitches along the other one.
  const moments = Math.round((frame.tall ? height : width) / side);
  const pitches = Math.round((frame.tall ? width : height) / side);
  const stepT = (frame.tall ? height : width) / moments;
  const stepP = (frame.tall ? width : height) / pitches;
  const { whole } = passage;
  const grid = whole.grid(moments, pitches, reading, 0, 0.012);
  const loud = loudParts(whole, moments, reading);
  const at = (t: number, p: number) => grid.values[p * moments + t] as number;
  const bands = Array.from({ length: pitches }, (_, p) => {
    let sum = 0;
    for (let t = 0; t < moments; t++) sum += at(t, p);
    return sum / moments;
  });
  const most = Math.max(...bands, 1e-6);
  const time = (t: number) => (t + 0.5) / moments;

  // The cloth is laid out in fields: cut in time where the music changes, and in
  // pitch so that every column holds as much sound as the next. No two are alike.
  const fields = Math.round(Math.min(get('fields'), pitches / 2, moments / 2));
  const cuts = cutsOf(passage, Math.max(1, Math.round((fields * moments) / pitches)));
  const total = bands.reduce((sum, level) => sum + level + most * 0.12, 0);
  const columnOf = bands.map((_, p) => {
    let sum = 0;
    for (let k = 0; k <= p; k++) sum += (bands[k] as number) + most * 0.12;
    return Math.min(fields - 1, Math.floor((sum / total) * fields - 1e-6));
  });
  // The middle of each column, for its ink.
  const middleOf = Array.from({ length: fields }, (_, field) => {
    const [first, last] = [columnOf.indexOf(field), columnOf.lastIndexOf(field)];
    return clamp((first + last + 1) / 2 / pitches);
  });
  const rowOf = Array.from({ length: moments }, (_, t) => {
    const next = cuts.findIndex((cut) => cut > (t + 0.5) / moments);
    return Math.max(0, (next < 0 ? cuts.length : next) - 1);
  });
  const sums = new Map<number, { sum: number; count: number }>();
  const fieldOf = (t: number, p: number) => (rowOf[t] as number) * fields + (columnOf[p] as number);
  for (let t = 0; t < moments; t++) {
    for (let p = 0; p < pitches; p++) {
      const own = sums.get(fieldOf(t, p)) ?? { sum: 0, count: 0 };
      sums.set(fieldOf(t, p), { sum: own.sum + at(t, p), count: own.count + 1 });
    }
  }
  const levels = [...sums].map(([field, { sum, count }]) => ({ field, level: sum / count }));
  // Every sheet uses all weaves: they follow the order of the fields, not their loudness alone.
  levels.sort((a, b) => a.level - b.level || a.field - b.field);
  const highest = Math.max(1e-6, levels.at(-1)?.level ?? 0);
  const weaveOf = new Map<number, Weave>();
  const levelOf = new Map<number, number>();
  levels.forEach(({ field, level }, i) => {
    levelOf.set(field, level / highest);
    const share = 0.6 * ((i + 0.5) / levels.length) + 0.4 * (level / highest);
    const own = Math.min(WEAVES.length - 1, Math.floor(share * WEAVES.length));
    weaveOf.set(field, WEAVES[own] as Weave);
  });
  const heard = (t: number, p: number) => levelOf.get(fieldOf(t, p)) as number;
  const wideAt = (ofMoment: boolean, t: number, p: number) => {
    const own = weaveOf.get(fieldOf(t, p)) as Weave;
    const share = ofMoment ? own.moment(t) : own.pitch(p);
    const range = (dial('taper', time(t)) / 100) * 0.9;
    const level = ofMoment ? (loud[t] as number) : (bands[p] as number) / most;
    // A solid field keeps a hair between its threads.
    const step = ofMoment ? stepT : stepP;
    const full = share * (dial('weight', time(t)) / 100) * lerp(1 - range, 1, level);
    // The threads of pitch are strung from the start. Those of time come in as they are heard.
    const now = ofMoment ? passage.heard(time(t)) : 1;
    return Math.min(step * full, step - 0.7) * now;
  };

  /** A piece of thread. Along runs with the thread, across is its middle. */
  const piece = (ofMoment: boolean, from: number, to: number, across: number, wide: number) => {
    if (to - from < 0.8) return null;
    // Moments lie across a tall frame and stand in a wide one.
    const flat = ofMoment === frame.tall;
    return flat
      ? ([fringe + from, fringe + across - wide / 2, to - from, wide] as const)
      : ([fringe + across - wide / 2, fringe + from, wide, to - from] as const);
  };
  const placeP = (p: number) => (frame.tall ? p + 0.5 : pitches - p - 0.5) * stepP;

  const run = (ofMoment: boolean, own: number) => {
    const crossings = ofMoment ? pitches : moments;
    const step = ofMoment ? stepP : stepT;
    const across = ofMoment ? (own + 0.5) * stepT : placeP(own);
    const level = ofMoment ? (loud[own] as number) : (bands[own] as number) / most;
    const loose = fringe * lerp(0.25, 1, level) * (own % 3 === 1 ? 0.8 : 1);
    /** The piece that is on the face of the cloth now. */
    let start: number | null = null;
    let [ink, wide, when]: [InkIndex, number, number] = [0, 0, 0];
    const add = (end: number) => {
      const rect = start === null || wide < 0.3 ? null : piece(ofMoment, start, end, across, wide);
      if (rect) shapes.of(ink).rect(when, ...rect);
      start = null;
    };
    for (let k = 0; k < crossings; k++) {
      // Pitch counts from the bottom of a wide frame, so go through crossings as they lie.
      const other = ofMoment && !frame.tall ? pitches - 1 - k : k;
      const [t, p] = ofMoment ? [own, other] : [other, own];
      const [from, to] = [k * step, (k + 1) * step];
      const nextWide = wideAt(ofMoment, t, p);
      const next = inkOf({
        time: time(t),
        pitch: middleOf[columnOf[p] as number] as number,
        level: heard(t, p),
      });
      if (nextWide <= 0) {
        add(from);
        continue;
      }
      const cross = wideAt(!ofMoment, t, p);
      const weave = weaveOf.get(fieldOf(t, p)) as Weave;
      const hole = ofMoment && (weave.holes?.(t, p) ?? false);
      const over = !hole && (cross <= 0 || weave.over(t, p) === ofMoment);
      if (start !== null && (next !== ink || nextWide !== wide)) add(from);
      // The threads of pitch hang out of the cloth at both ends.
      if (start === null) {
        start = k === 0 && !ofMoment ? -loose : from;
        [ink, wide, when] = [next, nextWide, time(t)];
      }
      if (over) continue;
      const cut = (hole ? step * 0.12 : cross / 2) + dial('gap', time(t));
      add((from + to) / 2 - cut);
      start = (from + to) / 2 + cut;
      [ink, wide, when] = [next, nextWide, time(t)];
    }
    add(crossings * step + (ofMoment ? 0 : loose));
  };
  for (let p = 0; p < pitches; p++) run(false, p);
  for (let t = 0; t < moments; t++) run(true, t);
}

/**
 * A plait on a lattice. A band runs along the diagonals and crosses another
 * wherever row and column add up to an odd number, over and under in turn. Where
 * a crossing is opened, both bands turn away from each other instead. Quiet
 * fields of the lattice stay empty, and the band turns back along their edge.
 */
function tieKnot(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const cells = squares(frame, Math.min(get('threads'), frame.short / 24));
  const [columns, rows] = [cells.columns * 2, cells.rows * 2];
  // The band needs room at the edge, where it turns.
  const most = Math.min(cells.width, cells.height) * 0.5;
  const margin = most * 0.36;
  const [w, h] = [(frame.width - margin * 2) / columns, (frame.height - margin * 2) / rows];
  const grid = passage.whole.grid(160, 48, reading, 0.012, 0.04);
  const place = (i: number, j: number): [number, number] => [margin + i * w, margin + j * h];
  const heard = (x: number, y: number) =>
    grid.at(clamp(frame.time(x, y)), clamp(frame.pitch(x, y)));
  const thick = (x: number, y: number) => {
    const time = clamp(frame.time(x, y));
    const range = (dial('taper', time) / 100) * 0.85;
    const level = heard(x, y) * passage.heard(time);
    return Math.min(w, h) * 1.25 * (dial('weight', time) / 100) * lerp(1 - range, 1, level);
  };

  // How loud each field is as a whole: its middle and the middles of its sides.
  const fields = Array.from({ length: cells.columns * cells.rows }, (_, n) => {
    const [i, j] = [(n % cells.columns) * 2 + 1, Math.floor(n / cells.columns) * 2 + 1];
    const around = [
      place(i, j),
      place(i - 1, j),
      place(i + 1, j),
      place(i, j - 1),
      place(i, j + 1),
    ];
    return around.reduce((sum, [x, y]) => sum + heard(x, y), 0) / around.length;
  });
  const loudest = Math.max(...fields);
  const now = (n: number) => {
    const middle = place((n % cells.columns) * 2 + 1, Math.floor(n / cells.columns) * 2 + 1);
    return passage.heard(clamp(frame.time(...middle)));
  };
  /** Whether the band runs through a field. There is none outside the lattice. */
  const filled = (column: number, row: number): boolean => {
    if (column < 0 || row < 0 || column >= cells.columns || row >= cells.rows) return false;
    const time = clamp(frame.time(...place(column * 2 + 1, row * 2 + 1)));
    const least = loudest * (dial('clear', time) / 100);
    const n = row * cells.columns + column;
    return (fields[n] as number) * now(n) >= least;
  };

  const inside: { i: number; j: number; level: number; before: boolean; after: boolean }[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      if ((i + j) % 2 === 0) continue;
      // Every crossing lies between two fields, one above the other or side by side.
      const [column, row] = [Math.floor(i / 2), Math.floor(j / 2)];
      const before = i % 2 ? filled(column, row - 1) : filled(column - 1, row);
      const after = filled(column, row);
      if (before || after) inside.push({ i, j, level: heard(...place(i, j)), before, after });
    }
  }
  const levels = inside
    .filter(({ before, after }) => before && after)
    .map(({ level }) => level)
    .sort((a, b) => a - b);

  // Small loops need fewer corners to look round.
  const bends = Math.max(5, Math.min(13, Math.round(Math.max(w, h) / 4)));
  for (const { i, j, level, before, after } of inside) {
    const [x, y] = place(i, j);
    const time = clamp(frame.time(x, y));
    const ink = inkOf({ time, pitch: clamp(frame.pitch(x, y)), level });
    const collector = shapes.of(ink);
    // The four points halfway to the next crossings, where pieces meet.
    const port = (di: number, dj: number): [number, number] => [x + (di * w) / 2, y + (dj * h) / 2];
    const curve = (from: [number, number], to: [number, number], bend: [number, number]) => {
      const xy: number[] = [];
      const widths: number[] = [];
      // Close steps at both ends, so that each piece ends square to its true direction, not to a
      // chord. Otherwise the next piece leaves a notch.
      const steps = [-0.02, 0, 0.02, 0.98, 1, 1.02];
      for (let k = 1; k < bends; k++) steps.splice(k + 2, 0, k / bends);
      for (const s of steps) {
        const [a, b, c] = [(1 - s) ** 2, 2 * s * (1 - s), s * s];
        const px = a * from[0] + b * bend[0] + c * to[0];
        const py = a * from[1] + b * bend[1] + c * to[1];
        xy.push(px, py);
        widths.push(thick(px, py));
      }
      collector.ribbon(time, xy, widths);
    };
    const edge = !before || !after;
    const rank = levels.indexOf(level) / Math.max(1, levels.length);
    if (edge || rank < dial('open', time) / 100) {
      // Turns lie along the direction in which the sound stays the same.
      const across = Math.abs(heard(x + w, y) - heard(x - w, y));
      const down = Math.abs(heard(x, y + h) - heard(x, y - h));
      const lying = edge ? i % 2 === 1 : across <= down;
      for (const side of [-1, 1]) {
        if (edge && !(side < 0 ? before : after)) continue;
        if (lying) curve(port(-1, side), port(1, side), [x, y + side * h * 0.08]);
        else curve(port(side, -1), port(side, 1), [x + side * w * 0.08, y]);
      }
      continue;
    }
    const falling = i % 2 === 0;
    for (const down of [true, false]) {
      const [a, b] = down ? [port(-1, -1), port(1, 1)] : [port(-1, 1), port(1, -1)];
      if (down === falling) {
        curve(a, b, [x, y]);
        continue;
      }
      // The band underneath stops short on both sides of the one above.
      const long = Math.hypot(w, h);
      const sine = (2 * w * h) / (w * w + h * h);
      const own = thick(x, y);
      const cut = (own / 2 + dial('gap', time)) / sine / long;
      if (cut >= 0.5) continue;
      for (const [from, sign] of [
        [a, 1],
        [b, -1],
      ] as const) {
        const to: [number, number] = [
          x - sign * (b[0] - a[0]) * cut,
          y - sign * (b[1] - a[1]) * cut,
        ];
        // The end is cut along the band above, not square, so the gap is even.
        const [ux, uy] = [((b[0] - a[0]) / long) * sign, ((b[1] - a[1]) / long) * sign];
        const [vx, vy] = [ux, -uy];
        const half = thick(from[0], from[1]) / 2;
        const slant = own / 2 / sine;
        const back: [number, number] = [from[0] - ux * 0.3, from[1] - uy * 0.3];
        const side = Math.sign(-uy * vx + ux * vy) || 1;
        collector.add(time, [
          ...[back[0] - uy * half, back[1] + ux * half],
          ...[to[0] + vx * slant * side, to[1] + vy * slant * side],
          ...[to[0] - vx * slant * side, to[1] - vy * slant * side],
          ...[back[0] + uy * half, back[1] - ux * half],
        ]);
      }
    }
  }
}
