import { type InkIndex, perInk, Shapes } from '../geometry.ts';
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
      hint: 'A woven pattern: loud places show the threads of time, quiet ones the threads of pitch.',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { threads: 13, weight: 88, gap: 7, taper: 75, fringe: 70 },
        reading: { floor: 0.06, contrast: 1 },
      },
    },
    {
      id: 'knot',
      name: 'Knot',
      hint: 'One band, knotted where it is loud. Where it is quiet it turns back instead of crossing.',
      marks: ['mark.opacity'],
      start: {
        params: { threads: 6, weight: 56, gap: 3.5, taper: 45, open: 42 },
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

/** The order in which crossings change sides as it gets louder: a satin, so no two neighbours follow. */
const SATIN = [0, 2, 4, 1, 3].map((shift) => [0, 1, 2, 3, 4].map((i) => (i * 2 + shift) % 5));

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
  const grid = passage.grid(moments, pitches, reading, 0, 0.012);
  const loud = passage.loudness(moments);
  const at = (t: number, p: number) => grid.values[p * moments + t] as number;
  const bands = Array.from({ length: pitches }, (_, p) => {
    let sum = 0;
    for (let t = 0; t < moments; t++) sum += at(t, p);
    return sum / moments;
  });
  const most = Math.max(...bands, 1e-6);
  const thick = (share: number, time: number, step: number) =>
    step * (dial('weight', time) / 100) * lerp(1 - (dial('taper', time) / 100) * 0.9, 1, share);
  const time = (t: number) => (t + 0.5) / moments;
  const wideT = Array.from({ length: moments }, (_, t) => thick(loud[t] as number, time(t), stepT));
  // Threads of pitch are fine and those of time broad, so the weave itself makes light and dark.
  const wideP = bands.map((level) => thick(level / most, 0.5, stepP) * 0.36);
  const momentOver = (t: number, p: number) =>
    at(t, p) * 0.95 > ((SATIN[p % 5]?.[t % 5] as number) + 0.6) / 5;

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
    const across = ofMoment ? (own + 0.5) * stepT : placeP(own);
    const wide = (ofMoment ? wideT[own] : wideP[own]) as number;
    const level = ofMoment ? (loud[own] as number) : (bands[own] as number) / most;
    const loose = fringe * lerp(0.25, 1, level) * (own % 3 === 1 ? 0.8 : 1);
    let start = -loose;
    let ink: InkIndex | null = null;
    let startTime = ofMoment ? time(own) : 0;
    const add = (end: number) => {
      const rect = piece(ofMoment, start, end, across, wide);
      if (rect && ink !== null) shapes.of(ink).rect(startTime, ...rect);
    };
    for (let k = 0; k < crossings; k++) {
      // Pitch counts from the bottom of a wide frame, so go through crossings as they lie.
      const other = ofMoment && !frame.tall ? pitches - 1 - k : k;
      const [t, p] = ofMoment ? [own, other] : [other, own];
      const middle = ofMoment ? placeP(p) : (t + 0.5) * stepT;
      const next = inkOf({ time: time(t), pitch: (p + 0.5) / pitches, level: at(t, p) });
      const over = momentOver(t, p) === ofMoment;
      ink ??= next;
      if (over) {
        // Pieces end where they dive, so an ink or a moment changes only in between.
        if (next !== ink && k > 0) {
          const edge = middle - (ofMoment ? stepP : stepT) / 2;
          if (edge > start) {
            add(edge);
            start = edge;
          }
          ink = next;
          startTime = time(t);
        }
        continue;
      }
      const cut = ((ofMoment ? wideP[p] : wideT[t]) as number) / 2 + dial('gap', time(t));
      add(middle - cut);
      start = middle + cut;
      ink = next;
      startTime = time(t);
    }
    add((ofMoment ? pitches * stepP : moments * stepT) + loose);
  };
  for (let p = 0; p < pitches; p++) run(false, p);
  for (let t = 0; t < moments; t++) run(true, t);
}

/**
 * A plait on a lattice. A band runs along the diagonals and crosses another
 * wherever row and column add up to an odd number, over and under in turn. Where
 * a crossing is opened, both bands turn away from each other instead.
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
  const grid = passage.grid(160, 48, reading, 0.012, 0.04);
  const place = (i: number, j: number): [number, number] => [margin + i * w, margin + j * h];
  const heard = (x: number, y: number) =>
    grid.at(clamp(frame.time(x, y)), clamp(frame.pitch(x, y)));
  const thick = (x: number, y: number) => {
    const time = clamp(frame.time(x, y));
    const range = (dial('taper', time) / 100) * 0.85;
    return Math.min(w, h) * 1.25 * (dial('weight', time) / 100) * lerp(1 - range, 1, heard(x, y));
  };

  const inside: { i: number; j: number; level: number }[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      if ((i + j) % 2) inside.push({ i, j, level: heard(...place(i, j)) });
    }
  }
  const levels = inside
    .filter(({ i, j }) => i > 0 && j > 0 && i < columns && j < rows)
    .map(({ level }) => level)
    .sort((a, b) => a - b);

  // Small loops need fewer corners to look round.
  const bends = Math.max(5, Math.min(13, Math.round(Math.max(w, h) / 4)));
  for (const { i, j, level } of inside) {
    const [x, y] = place(i, j);
    const time = clamp(frame.time(x, y));
    const ink = inkOf({ time, pitch: clamp(frame.pitch(x, y)), level });
    const collector = shapes.of(ink);
    // The four points halfway to the next crossings, where pieces meet.
    const port = (di: number, dj: number): [number, number] => [x + (di * w) / 2, y + (dj * h) / 2];
    const curve = (from: [number, number], to: [number, number], bend: [number, number]) => {
      const xy: number[] = [];
      const widths: number[] = [];
      for (let k = 0; k <= bends; k++) {
        const s = lerp(-0.02, 1.02, k / bends);
        const [a, b, c] = [(1 - s) ** 2, 2 * s * (1 - s), s * s];
        const px = a * from[0] + b * bend[0] + c * to[0];
        const py = a * from[1] + b * bend[1] + c * to[1];
        xy.push(px, py);
        widths.push(thick(px, py));
      }
      collector.ribbon(time, xy, widths);
    };
    const flat = j === 0 || j === rows;
    const upright = i === 0 || i === columns;
    const rank = levels.indexOf(level) / Math.max(1, levels.length);
    if (flat || upright || rank < dial('open', time) / 100) {
      // Turns lie along the direction in which the sound stays the same.
      const across = Math.abs(heard(x + w, y) - heard(x - w, y));
      const down = Math.abs(heard(x, y + h) - heard(x, y - h));
      const lying = flat || (!upright && across <= down);
      for (const side of [-1, 1]) {
        if (lying) {
          if ((j === 0 && side < 0) || (j === rows && side > 0)) continue;
          curve(port(-1, side), port(1, side), [x, y + side * h * 0.08]);
        } else {
          if ((i === 0 && side < 0) || (i === columns && side > 0)) continue;
          curve(port(side, -1), port(side, 1), [x + side * w * 0.08, y]);
        }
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
