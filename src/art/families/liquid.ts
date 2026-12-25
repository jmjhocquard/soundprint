import { contours } from 'd3-contour';
import { createRandom } from '../../audio/random.ts';
import { type InkIndex, Lines, perInk, Shapes } from '../geometry.ts';
import { isolines } from '../isolines.ts';
import { type Frame, frameOf, spreadPitch, toPage } from '../local.ts';
import { type ArtInput, clamp, type Family, lerp, reader } from '../types.ts';

/** A drop, or the end of a run that comes down from the top edge. */
interface Drop {
  x: number;
  y: number;
  radius: number;
  /** What the radius is when all of the moment is heard. */
  full: number;
  /** Half the width of the run above it. */
  stem?: number;
  hollow: boolean;
  time: number;
  pitch: number;
  strength: number;
}

/** Flat silhouettes of something that runs together. */
export const liquid: Family = {
  id: 'liquid',
  name: 'Liquid',
  hint: 'Every strong moment is a drop, and drops that come close run together.',
  forms: [
    {
      id: 'drops',
      name: 'Drops',
      hint: 'Drops where the attacks are, with outlines that echo around them.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { drops: 26, size: 88, merge: 34, hollow: 30, echoes: 7, gap: 12, weight: 4 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
    {
      id: 'pour',
      name: 'Pour',
      hint: 'Ink running down the sheet. Each run is a moment, as long as it is loud.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { drops: 11, size: 100, merge: 40, hollow: 0, length: 94 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
    {
      id: 'ripple',
      name: 'Ripple',
      hint: 'Solid bands at even distances around the drops, out to the edge.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { drops: 14, size: 100, merge: 52, hollow: 30, gap: 24, weight: 11 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'drops',
      label: 'Drops',
      min: 1,
      max: 120,
      step: 1,
      hint: 'How many of the strongest moments become one.',
    },
    {
      id: 'size',
      label: 'Size',
      min: 20,
      max: 220,
      step: 1,
      unit: '%',
      hint: 'Size of the drops.',
      live: true,
    },
    {
      id: 'merge',
      label: 'Merge',
      min: 2,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far apart drops already run together.',
    },
    {
      id: 'hollow',
      label: 'Hollow',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Share of the drops that are rings, highest pitch first.',
    },
    {
      id: 'echoes',
      label: 'Echoes',
      min: 0,
      max: 24,
      step: 1,
      hint: 'Outlines around the silhouette.',
      forms: ['drops'],
    },
    {
      id: 'length',
      label: 'Length',
      min: 10,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far down the loudest run gets.',
      forms: ['pour'],
      live: true,
    },
    {
      id: 'gap',
      label: 'Gap',
      min: 5,
      max: 60,
      step: 1,
      hint: 'Distance from one outline to the next.',
      forms: ['drops', 'ripple'],
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 0.5,
      max: 30,
      step: 0.1,
      hint: 'Thickness of the outlines or bands.',
      vary: 0.05,
      forms: ['drops', 'ripple'],
      live: ['drops'],
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const drops = input.form === 'pour' ? runsOf(input, frame) : dropsOf(input, frame);
    if (!drops.length) return [];
    return toPage(drawSurface(input, frame, drops), input.box, input.unit, frame);
  },
};

function dropsOf(input: ArtInput, frame: Frame): Drop[] {
  const get = reader(input.params);
  const { passage } = input;
  const moments = passage.whole.landmarks(Math.round(get('drops')));
  const random = createRandom(input.seed ^ 0x11d5);
  // A few drops are large and many small, however even the attacks are.
  const order = moments
    .map((_, i) => i)
    .sort((a, b) => {
      const [p, q] = [moments[a]?.strength ?? 0, moments[b]?.strength ?? 0];
      return q - p || a - b;
    });
  const base = Math.sqrt((frame.width * frame.height) / 34) * 0.62;
  const spread = spreadPitch(moments);
  const drops: Drop[] = [];
  order.forEach((index, rank) => {
    const { time, pitch, strength } = moments[index] as (typeof moments)[number];
    const radius =
      base * lerp(1.45, 0.2, (rank / Math.max(8, order.length)) ** 0.42) * lerp(0.7, 1, strength);
    const [x, y] = frame.place(lerp(0.07, 0.93, time), lerp(0.1, 0.9, spread(pitch)));
    const lean = (random() - 0.5) * frame.short * 0.1;
    const own = radius * (input.dial('size', time) / 100);
    // Ripples cover the sheet and may be cut by it. Drops stay whole, with room for their outlines.
    const echoes = input.form === 'drops' ? Math.round(get('echoes')) * get('gap') : 0;
    // Far enough under the surface that no outline of several drops together is left.
    const gone = echoes ? echoes * 1.4 + base * 0.3 : 0;
    const room = input.form === 'drops' ? own + Math.min(echoes * 1.15, frame.short * 0.12) : 0;
    const within = (at: number, most: number) =>
      room * 2 < most ? clamp(at, room, most - room) : most / 2;
    drops.push({
      x: within(frame.tall ? x + lean : x, frame.width),
      y: within(frame.tall ? y : y + lean, frame.height),
      time,
      // Strong attacks are often equally strong. Their order still tells large from small.
      strength: 1 - rank / order.length,
      pitch: spread(pitch),
      // While a moment is not heard its drop sinks away, and its outlines go after it.
      radius: lerp(-gone, own, passage.heard(time)),
      full: own,
      hollow: false,
    });
  });
  return hollowed(drops, get('hollow') / 100);
}

function hollowed(drops: Drop[], share: number): Drop[] {
  const rings = [...drops]
    .sort((a, b) => b.pitch - a.pitch || a.time - b.time)
    .slice(0, Math.round(drops.length * share));
  for (const drop of rings) drop.hollow = true;
  return drops;
}

/** How many runs come down side by side. */
const runsAcross = ({ params }: ArtInput, frame: Frame) =>
  Math.max(
    1,
    Math.round(Math.min((reader(params)('drops') * frame.width) / frame.short, frame.width / 8)),
  );

/** Where one run ends and the next begins. The heavier one gets more room, or its drop would be cut. */
const border = (a: Drop, b: Drop) => lerp(a.x, b.x, a.radius / (a.radius + b.radius));

/** The part of an outline between two upright lines (Sutherland and Hodgman, 1974). */
function between(outline: readonly [number, number][], left: number, right: number) {
  let points = [...outline];
  for (const [edge, side] of [
    [left, 1],
    [right, -1],
  ] as const) {
    const kept: [number, number][] = [];
    points.forEach(([x, y], i) => {
      const [px, py] = points.at(i - 1) as [number, number];
      const [now, last] = [(x - edge) * side >= 0, (px - edge) * side >= 0];
      if (now !== last) kept.push([edge, lerp(py, y, (edge - px) / (x - px))]);
      if (now) kept.push([x, y]);
    });
    points = kept;
  }
  return points;
}

function runsOf(input: ArtInput, frame: Frame): Drop[] {
  const { passage, dial } = input;
  const get = reader(input.params);
  const count = runsAcross(input, frame);
  const { whole } = passage;
  const loud = whole.loudness(count);
  const low = whole.grid(count, 3, input.reading);
  const tone = passage.track(passage.map.centroid, count);
  const step = frame.width / count;
  const [dull, bright] = [Math.min(...tone), Math.max(...tone)];
  const [least, most] = [Math.min(...loud), Math.max(...loud)];
  const moments = whole.landmarks(count * 4);
  const spread = spreadPitch(moments);
  // The strongest attack in a moment decides how much ink comes down there.
  const heavy = Array.from({ length: count }, (_, i) => {
    let hit = 0;
    for (const { time, strength } of moments) {
      if (Math.abs(time - (i + 0.5) / count) * count <= 0.5) hit = Math.max(hit, strength);
    }
    return 0.4 * (low.values[i] as number) + 0.6 * hit;
  });
  // Where everything is loud, the runs would fill the sheet as one slab. They share its width.
  const even = Math.min(1, 0.68 / Math.max(1e-6, heavy.reduce((a, b) => a + b, 0) / count));
  const drops: Drop[] = [];
  for (let i = 0; i < count; i++) {
    const time = (i + 0.5) / count;
    const own = loud[i] as number;
    if (own <= 0) continue;
    const share = own * lerp(1, 0.25, (most - own) / Math.max(0.1, most - least));
    const weight = (heavy[i] as number) * even;
    const radius = step * lerp(0.16, 0.6, weight ** 1.5) * (dial('size', time) / 100);
    const deep = frame.height * (dial('length', time) / 100) * share * lerp(0.5, 1, weight);
    drops.push({
      ...{ x: (i + 0.5) * step, y: Math.max(0, Math.min(deep, frame.height - radius * 1.1)) },
      ...{ radius, full: radius, stem: radius * 0.74, hollow: false },
      ...{
        time,
        pitch: ((tone[i] as number) - dull) / Math.max(0.1, bright - dull),
        strength: own,
      },
    });
  }
  // The strongest attacks fall free below their run.
  const runs = [...drops];
  for (const { time, strength, pitch } of moments.sort((a, b) => b.strength - a.strength)) {
    const run = runs[Math.min(runs.length - 1, Math.floor(time * runs.length))];
    if (!run || drops.length > runs.length * 1.6) continue;
    const radius = run.radius * lerp(0.4, 0.8, strength);
    const y = run.y + run.radius + radius * 3 + (1 - pitch) * frame.height * 0.2;
    const taken = drops.some((other) => !other.stem && other.x === run.x);
    if (y + radius > frame.height || taken) continue;
    drops.push({
      ...{ x: run.x, y, radius, full: radius, hollow: false },
      ...{ time, pitch: spread(pitch), strength },
    });
  }
  // A run comes down as its moment is heard, and grows thin before it is gone.
  const now = drops.flatMap((drop) => {
    const share = passage.heard(drop.time);
    if (share < 0.02) return [];
    const thin = Math.sqrt(share);
    const stem = drop.stem && drop.stem * thin;
    return { ...drop, y: drop.y * share, radius: drop.radius * thin, stem };
  });
  return hollowed(now, get('hollow') / 100);
}

/** How far beyond the nearest drop, in steps of `soft`, another one still counts: e^-14 is under a millionth. */
const REACH = 14;
/** Cells along the side of a tile that shares one list of drops. */
const TILE = 8;

/**
 * Depth below the surface, about in units, and which drop is nearest.
 * Distances to all drops are joined by a smooth minimum (Quilez, 2013), so the
 * necks between them are round and lines of equal depth lie at even distances.
 * No distance changes faster than the place does, so one look from the middle
 * of a tile tells which drops can count anywhere in it.
 */
function sampleField(
  drops: readonly Drop[],
  { width, height }: Frame,
  columns: number,
  rows: number,
  soft: number,
  pool: boolean,
) {
  const depths = new Float64Array(columns * rows);
  /** The same for the holes in the drops, which are cut out at the end. */
  const hollows = new Float64Array(columns * rows).fill(Infinity);
  const nearest = new Uint16Array(columns * rows);
  const count = drops.length;
  const xs = Float64Array.from(drops, ({ x }) => x);
  const ys = Float64Array.from(drops, ({ y }) => y);
  const radii = Float64Array.from(drops, ({ radius }) => radius);
  const stems = Float64Array.from(drops, ({ stem }) => stem ?? 0);
  const holes = Int32Array.from(drops.flatMap(({ hollow }, i) => (hollow ? [i] : [])));
  const [across, down] = [width / columns, height / rows];
  const half = (TILE / 2) * Math.hypot(across, down);
  const away = new Float64Array(count);
  const kept = new Int32Array(count);
  const open = new Int32Array(count);
  const distanceTo = (i: number, x: number, y: number) => {
    const dx = x - (xs[i] as number);
    const dy = y - (ys[i] as number);
    const far = Math.sqrt(dx * dx + dy * dy);
    const distance = far - (radii[i] as number);
    const stem = stems[i] as number;
    return stem > 0 ? Math.min(distance, (dy < 0 ? Math.abs(dx) : far) - stem) : distance;
  };
  const soften = soft * 0.5;
  const sharp = -1 / soft;

  for (let top = 0; top < rows; top += TILE) {
    for (let left = 0; left < columns; left += TILE) {
      const [mx, my] = [(left + TILE / 2) * across, (top + TILE / 2) * down];
      let least = Infinity;
      for (let i = 0; i < count; i++) {
        away[i] = distanceTo(i, mx, my);
        if ((away[i] as number) < least) least = away[i] as number;
      }
      let near = 0;
      for (let i = 0; i < count; i++) {
        if ((away[i] as number) <= least + 2 * half + REACH * soft) kept[near++] = i;
      }
      least = Infinity;
      for (const i of holes) {
        const [dx, dy] = [mx - (xs[i] as number), my - (ys[i] as number)];
        away[i] = Math.sqrt(dx * dx + dy * dy) - (radii[i] as number) * 0.52;
        if ((away[i] as number) < least) least = away[i] as number;
      }
      let rings = 0;
      for (const i of holes) {
        if ((away[i] as number) <= least + 2 * half + REACH * soften) open[rings++] = i;
      }

      for (let r = top; r < Math.min(rows, top + TILE); r++) {
        const y = (r + 0.5) * down;
        // Runs come out of a pool along the top edge.
        const base = pool ? Math.exp((soft - y) / soft) : 0;
        for (let c = left; c < Math.min(columns, left + TILE); c++) {
          const x = (c + 0.5) * across;
          let sum = base;
          let closest = Infinity;
          let which = 0;
          for (let n = 0; n < near; n++) {
            const i = kept[n] as number;
            const distance = distanceTo(i, x, y);
            if (distance < closest) {
              closest = distance;
              which = i;
            }
            sum += Math.exp(distance * sharp);
          }
          let hollow = 0;
          for (let n = 0; n < rings; n++) {
            const i = open[n] as number;
            const dx = x - (xs[i] as number);
            const dy = y - (ys[i] as number);
            const inside = Math.sqrt(dx * dx + dy * dy) - (radii[i] as number) * 0.52;
            hollow += Math.exp(-inside / soften);
          }
          depths[r * columns + c] = sum > 0 ? soft * Math.log(sum) : -closest;
          if (rings) hollows[r * columns + c] = hollow > 0 ? -soften * Math.log(hollow) : 1e6;
          nearest[r * columns + c] = which;
        }
      }
    }
  }
  return { depths, hollows, nearest };
}

/** Reads a grid at twice as many places both ways, along cubic curves (Catmull and Rom, 1974). */
function twiceAsFine(values: Float64Array, columns: number, rows: number): Float64Array {
  const stretch = (from: Float64Array, count: number, lines: number) => {
    // Turns the grid on its side as it goes, so two rounds do both ways.
    const to = new Float64Array(count * 2 * lines);
    for (let line = 0; line < lines; line++) {
      const base = line * count;
      const read = (i: number): number => {
        if (i < 0) return 2 * (from[base] as number) - (from[base + 1] as number);
        if (i < count) return from[base + i] as number;
        return 2 * (from[base + count - 1] as number) - (from[base + count - 2] as number);
      };
      for (let i = 0; i < count; i++) {
        const [a, b, c] = [read(i - 1), read(i), read(i + 1)];
        // Weights of the curve a quarter of a step before and after place i.
        const before = i ? read(i - 2) : 2 * a - b;
        const after = i < count - 1 ? read(i + 2) : 2 * c - b;
        to[i * 2 * lines + line] = (-3 * before + 29 * a + 111 * b - 9 * c) / 128;
        to[(i * 2 + 1) * lines + line] = (-9 * a + 111 * b + 29 * c - 3 * after) / 128;
      }
    }
    return to;
  };
  return stretch(stretch(values, columns, rows), rows, columns * 2);
}

/** The field for drawing. Where everything runs together widely it is smooth, and a coarser look will do. */
function fieldOf(
  drops: readonly Drop[],
  frame: Frame,
  columns: number,
  rows: number,
  soft: number,
  pool: boolean,
) {
  const smooth = soft > (16 * frame.width) / columns && columns % 2 === 0 && rows % 2 === 0;
  const [wide, high] = smooth ? [columns / 2, rows / 2] : [columns, rows];
  const field = sampleField(drops, frame, wide, high, soft, pool);
  const holes = drops.some(({ hollow }) => hollow);
  const depths = smooth ? twiceAsFine(field.depths, wide, high) : field.depths;
  if (holes) {
    const hollows = smooth ? twiceAsFine(field.hollows, wide, high) : field.hollows;
    for (let i = 0; i < depths.length; i++) {
      depths[i] = Math.min(depths[i] as number, hollows[i] as number);
    }
  }
  if (!smooth) return { depths, nearest: field.nearest };
  const nearest = new Uint16Array(columns * rows);
  for (let i = 0; i < nearest.length; i++) {
    const [c, r] = [i % columns, Math.floor(i / columns)];
    nearest[i] = field.nearest[(r >> 1) * wide + (c >> 1)] as number;
  }
  return { depths, nearest };
}

/**
 * Closed outlines at even depths, `count` of them from `top` downwards, all in
 * one pass. Their points are grid places, with 0 and `columns` at the edges.
 */
function outlinesAt(
  depths: Float64Array,
  columns: number,
  rows: number,
  top: number,
  gap: number,
  count: number,
): [number, number][][][] {
  // The outer cells are repeated on the edge itself. Around that lies a border
  // far below everything, which closes what runs off the sheet.
  const wide = columns + 4;
  const high = rows + 4;
  const padded = new Float64Array(wide * high).fill(-1e9);
  for (let r = 1; r < high - 1; r++) {
    const from = Math.max(0, Math.min(rows - 1, r - 2)) * columns;
    padded.set(depths.subarray(from, from + columns), r * wide + 2);
    padded[r * wide + 1] = depths[from] as number;
    padded[(r + 1) * wide - 2] = depths[from + columns - 1] as number;
  }
  const place = (at: number, most: number) => {
    if (at <= 2) return Math.max(0, at - 1) / 2;
    return at < most + 1 ? at - 1.5 : Math.min(most, most - 0.5 + (at - most - 1) / 2);
  };
  const low = top - (count - 0.5) * gap;
  const levels: [number, number][][][] = Array.from({ length: count }, () => []);
  for (const { level, xy } of isolines(padded, wide, high, low, low + count * gap, count)) {
    const ring: [number, number][] = [];
    for (let i = 0; i < xy.length; i += 2) {
      ring.push([place(xy[i] as number, columns), place(xy[i + 1] as number, rows)]);
    }
    (levels[count - 1 - level] as [number, number][][]).push(ring);
  }
  return levels;
}

function drawSurface(input: ArtInput, frame: Frame, drops: readonly Drop[]) {
  const { dial, form, ink: inkOf } = input;
  const get = reader(input.params);
  const cell = Math.sqrt((frame.width * frame.height) / 40_000);
  // Even numbers, so that every second place is a grid as well.
  const columns = 2 * Math.max(2, Math.ceil(frame.width / cell / 2));
  const rows = 2 * Math.max(2, Math.ceil(frame.height / cell / 2));
  const reach = Math.sqrt(drops.reduce((sum, { full }) => sum + full ** 2, 0) / drops.length);
  const soft = Math.max(1, reach * (get('merge') / 100) * 0.9);

  const { depths, nearest } = fieldOf(drops, frame, columns, rows, soft, form === 'pour');
  const near = (x: number, y: number) => {
    const c = Math.max(0, Math.min(columns - 1, Math.floor(x)));
    const r = Math.max(0, Math.min(rows - 1, Math.floor(y)));
    return drops[nearest[r * columns + c] as number] as Drop;
  };
  const trace = contours().size([columns, rows]);
  const values = depths as unknown as number[];
  const place = ([x, y]: number[]): [number, number] => [
    ((x as number) / columns) * frame.width,
    ((y as number) / rows) * frame.height,
  ];
  const inkFor = (drop: Drop): InkIndex =>
    inkOf({ time: drop.time, pitch: drop.pitch, level: drop.strength });

  const solid = perInk(() => new Shapes());
  /** One silhouette with its holes takes the ink of the strongest drop in it. */
  const fill = (level: number) => {
    for (const rings of trace.contour(values, level).coordinates) {
      const outer = rings[0] as [number, number][];
      let main = near(...(outer[0] as [number, number]));
      for (const [x, y] of outer) {
        const drop = near(x, y);
        if (drop.radius > main.radius) main = drop;
      }
      const collector = solid.of(inkFor(main));
      for (const ring of rings) collector.add(main.time, ring.slice(0, -1).flatMap(place));
    }
  };

  if (form === 'pour') {
    const runs = drops.filter(({ stem }) => stem);
    const strip = frame.width / runsAcross(input, frame);
    // What has run together is still cut where one run ends, so each keeps its own moment.
    for (const rings of trace.contour(values, 0).coordinates) {
      const outlines = rings.map((ring) => ring.slice(0, -1).map(place));
      const xs = (outlines[0] as [number, number][]).map(([x]) => x);
      const [from, to] = [Math.min(...xs), Math.max(...xs)];
      const held = runs.filter(({ x }) => x > from && x < to);
      // A silhouette without a run in it is a drop that fell free.
      if (!(outlines[0] as [number, number][]).some(([, y]) => y < cell)) {
        const [x, y] = (rings[0] as [number, number][])[0] as [number, number];
        const drop = near(x, y);
        for (const outline of outlines) solid.of(inkFor(drop)).add(drop.time, outline.flat());
        continue;
      }
      held.forEach((run, i) => {
        // Silent places have no run, so the pool there goes to its neighbours.
        const before = held[i - 1];
        const after = held[i + 1];
        const left = before ? border(before, run) : from - strip;
        const right = after ? border(run, after) : to + strip;
        for (const outline of outlines) {
          const piece = between(outline, left, right);
          if (piece.length > 2) solid.of(inkFor(run)).add(run.time, piece.flat());
        }
      });
    }
    return solid.layers({ compound: true });
  }
  const gap = Math.max(get('gap'), cell * 1.6);
  if (form === 'ripple') {
    let least = 0;
    for (const depth of depths) least = Math.min(least, depth);
    const count = Math.min(80, Math.ceil(-least / gap) + 1);
    const thick = Math.min(gap * 0.85, get('weight'));
    // Bands are what lies between two depths, so each is one path with its own hole.
    const outers = outlinesAt(depths, columns, rows, 0, gap, count);
    const inners = outlinesAt(depths, columns, rows, thick, gap, count);
    outers.forEach((outer, i) => {
      if (!outer[0]) return;
      const drop = near(...(outer[0][0] as [number, number]));
      const collector = solid.of(input.inks.turn(i));
      for (const ring of i ? [...outer, ...(inners[i] ?? [])] : outer) {
        const outline: number[] = [];
        for (let k = 0; k + 1 < ring.length; k++) {
          outline.push(...place(ring[k] as [number, number]));
        }
        collector.add(drop.time, outline);
      }
    });
    return solid.layers({ compound: true });
  }

  fill(0);
  const lines = perInk(() => new Lines());
  const echoes = outlinesAt(depths, columns, rows, -gap, gap, Math.round(get('echoes')));
  for (const [index, rings] of echoes.entries()) {
    const i = index + 1;
    for (const ring of rings) {
      let current: Drop | null = null;
      let collector: Lines | null = null;
      ring.forEach(([x, y], k) => {
        const [px, py] = place([x, y]);
        const before = ring[k - 1];
        // Where it meets the edge of the sheet the outline stops instead of running along it.
        const edge = (a: number, b: number) =>
          a <= 0.5 || b <= 0.5 || a >= columns - 0.5 || b >= rows - 0.5;
        if (edge(x, y) && (!before || edge(...before))) {
          collector = null;
          current = null;
          return;
        }
        const drop = near(x, y);
        if (drop !== current || !collector) {
          collector?.to(px, py);
          current = drop;
          const width = dial('weight', drop.time) * (1 - (i - 1) / (get('echoes') + 2));
          collector = lines.of(inkFor(drop)).begin(Math.min(gap * 0.8, width), drop.time);
        }
        collector.to(px, py);
      });
    }
  }
  return [...lines.layers(), ...solid.layers({ compound: true })];
}
