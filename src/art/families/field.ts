import { createNoise2D, createNoise3D } from 'simplex-noise';
import { createRandom } from '../../audio/random.ts';
import { type InkIndex, Lines, perInk, Shapes } from '../geometry.ts';
import { isolines, relax } from '../isolines.ts';
import { type ArtInput, clamp, ease, type Family, reader } from '../types.ts';

const TAU = Math.PI * 2;

/** Lines that flow, bend and grow with the sound. */
export const field: Family = {
  id: 'field',
  name: 'Field',
  hint: 'Lines that bend around events, the way water bends around stones.',
  forms: [
    {
      id: 'eddies',
      name: 'Eddies',
      hint: 'Attacks become whirlpools in a stream of time.',
      moves: 'levels',
      marks: ['mark.opacity'],
    },
    {
      id: 'rings',
      name: 'Growth rings',
      hint: 'Each ring is a moment. Loud moments grow more.',
      marks: ['mark.weight', 'mark.density', 'mark.opacity'],
    },
    {
      id: 'veil',
      name: 'Veil',
      hint: 'A cloth of parallel lines, folded by the sound.',
      marks: ['mark.weight', 'mark.density', 'mark.opacity'],
    },
  ],
  params: [
    {
      id: 'lines',
      label: 'Density',
      min: 16,
      max: 260,
      step: 1,
      hint: 'Lines or rings on the sheet.',
    },
    {
      id: 'force',
      label: 'Force',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How hard the sound bends them.',
      vary: 0.24,
      live: ['rings', 'veil'],
    },
    {
      id: 'scale',
      label: 'Scale',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Small, tight forms or broad ones.',
      vary: 0.35,
    },
    {
      id: 'events',
      label: 'Events',
      min: 1,
      max: 60,
      step: 1,
      hint: 'How many attacks or swells take part.',
      vary: 0.25,
      forms: ['eddies'],
    },
    {
      id: 'drift',
      label: 'Drift',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Adds seeded wandering to the sound.',
      vary: 0.4,
    },
    {
      id: 'turn',
      label: 'Rotation',
      min: -90,
      max: 90,
      step: 1,
      unit: '°',
      hint: 'Direction of the flow.',
      vary: 0.25,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 0.3,
      max: 8,
      step: 0.1,
      hint: 'Line weight.',
      vary: 0.06,
      live: true,
    },
    {
      id: 'swell',
      label: 'Swell',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much level thickens a line.',
    },
  ],
  draw(input) {
    if (input.form === 'rings') return drawRings(input);
    if (input.form === 'veil') return drawVeil(input);
    return drawEddies(input);
  },
};

function drawEddies({
  passage,
  box,
  params,
  ink: inkOf,
  dial,
  reading,
  seed,
  unit,
  offset,
}: ArtInput) {
  const get = reader(params);
  const angle = (get('turn') * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const force = get('force') / 100;
  const drift = get('drift') / 100;
  const noise = createNoise2D(createRandom(seed));
  const random = createRandom(seed ^ 0x3c6e);
  const size = Math.min(box.width, box.height);
  const sound = passage.grid(240, 48, reading, 0.006, 0.03);

  // Position along the flow is time, position across it is pitch.
  const reachU = (Math.abs(box.width * cos) + Math.abs(box.height * sin)) / 2;
  const reachV = (Math.abs(box.width * sin) + Math.abs(box.height * cos)) / 2;
  const mx = box.x + box.width / 2;
  const my = box.y + box.height / 2;
  const toSound = (x: number, y: number) => {
    const along = (x - mx) * cos + (y - my) * sin;
    const across = -(x - mx) * sin + (y - my) * cos;
    return { u: (along / reachU + 1) / 2, v: 1 - (across / reachV + 1) / 2 };
  };

  const events = passage.landmarks(Math.round(get('events')));
  // Pitches are spread to the full height, so a bass-heavy track does not crowd one edge.
  const order = [...events].sort((a, b) => a.pitch - b.pitch);
  const stones = events.map((event) => {
    const rank = order.length > 1 ? order.indexOf(event) / (order.length - 1) : 0.5;
    const across = (0.5 - (rank * 0.55 + event.pitch * 0.45)) * 2 * 0.86 * reachV;
    const along = (event.time * 2 - 1) * 0.94 * reachU;
    const spread = size * (0.035 + 0.17 * (get('scale') / 100)) * (0.55 + 0.9 * event.strength);
    // Which way it turns follows the stereo image, and alternates when centred.
    const side = Math.abs(event.pan) > 0.06 ? Math.sign(event.pan) : random() < 0.5 ? -1 : 1;
    return {
      x: mx + along * cos - across * sin,
      y: my + along * sin + across * cos,
      spread,
      push: side * force * spread * 2.1 * (0.45 + event.strength),
    };
  });

  const cell = size / 150;
  // Links from 1.x read the noise at the place their frame had on the sheet.
  const [ox, oy] = [(offset?.x ?? 0) * size, (offset?.y ?? 0) * size];
  // The short side is 150 cells, whichever way its division rounds.
  const cells = (side: number) => Math.ceil(side / cell - 1e-6);
  const columns = cells(box.width) + 1;
  const rows = cells(box.height) + 1;
  const stream = new Float64Array(columns * rows);
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const x = box.x + c * cell;
      const y = box.y + r * cell;
      let value = -(x - mx) * sin + (y - my) * cos;
      const f = 1.6 / size;
      const [nx, ny] = [(x + ox) * f, (y + oy) * f];
      value += drift * size * 0.16 * (noise(nx, ny) + 0.4 * noise(nx * 2.3 + 9, ny * 2.3));
      for (const stone of stones) {
        const d = ((x - stone.x) ** 2 + (y - stone.y) ** 2) / (stone.spread * stone.spread);
        // Falls off slowly, so distant lines still lean towards an event.
        if (d < 40) value += stone.push / (1 + d) ** 1.35;
      }
      stream[r * columns + c] = value;
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
  }
  const count = Math.round(get('lines'));
  const step = (high - low) / count;
  const shapes = perInk(() => new Shapes());
  const weight = get('weight') * unit;
  const swell = get('swell') / 100;
  /** Distance to the neighbouring lines, from how steep the field is here. */
  const spacingAt = (x: number, y: number) => {
    const c = Math.min(columns - 2, Math.max(1, Math.round(x)));
    const r = Math.min(rows - 2, Math.max(1, Math.round(y)));
    const i = r * columns + c;
    const across = ((stream[i + 1] as number) - (stream[i - 1] as number)) / 2;
    const down = ((stream[i + columns] as number) - (stream[i - columns] as number)) / 2;
    return (step / (Math.hypot(across, down) || 1e-9)) * cell;
  };
  // Closer than this, lines would close up into a solid.
  const least = 3.4 * unit + weight * 0.9;
  /** How much of a line prints where it has this much space, 0 to 1. */
  const roomFor = (space: number) => ease(space / least - 0.6);

  for (const line of isolines(stream, columns, rows, low, high, count)) {
    const points = relax(line, 3);
    // Every other line thins out first where the field crowds, then every other of the rest.
    const rank = line.level % 2 === 1 ? 1 : line.level % 4 === 2 ? 2 : line.level % 8 === 4 ? 4 : 8;
    let stretch: Station[] = [];
    const flush = () => {
      if (stretch.length > 1) printStretch(stretch, shapes);
      stretch = [];
    };
    for (let p = 0; p < points.length; p += 2) {
      const gx = points[p] as number;
      const gy = points[p + 1] as number;
      const spacing = spacingAt(gx, gy);
      const room = rank === 8 ? 1 : roomFor(spacing * rank);
      if (room === 0) {
        flush();
        continue;
      }
      const x = box.x + gx * cell;
      const y = box.y + gy * cell;
      const { u, v } = toSound(x, y);
      const level = sound.at(clamp(u), clamp(v));
      const next = inkOf({ time: u, pitch: v, level });
      const full = dial('weight', clamp(u)) * unit * (1 - swell * 0.75 + swell * 3.2 * level);
      // Lines that thin out leave their room to the ones that stay, as gradually as they go.
      let free = spacing;
      for (let lower = 1; lower < rank; lower *= 2) {
        free += spacing * lower * (1 - roomFor(spacing * lower));
      }
      const width = Math.max(0.35 * unit, Math.min(full, free * 0.62)) * room;
      stretch.push({ x, y, width, ink: next, time: clamp(u) });
    }
    // An unbroken loop runs on over its own start, so the two ends cannot show.
    if (line.closed && stretch.length === points.length / 2) stretch.push(...stretch.slice(1, 3));
    flush();
  }
  return shapes.layers();
}

/** A point on a flow line, and how the line prints there. */
interface Station {
  x: number;
  y: number;
  width: number;
  ink: InkIndex;
  time: number;
}

/** Steps a piece of line runs for before the next one, with a time of its own, takes over. */
const PIECE = 30;

/** Prints an unbroken line in pieces: a new one for each ink, and often enough to follow the sound. */
function printStretch(
  stretch: readonly Station[],
  shapes: ReturnType<typeof perInk<Shapes>>,
): void {
  const xy: number[] = [];
  const widths: number[] = [];
  /** Where each station ended up among the points. */
  const places: number[] = [];
  const at = (i: number) => stretch[Math.max(0, Math.min(stretch.length - 1, i))] as Station;
  // Swells and thins over several steps, never in a knuckle.
  let smoothed = stretch.map(({ width }) => width);
  for (let pass = 0; pass < 8; pass++) {
    smoothed = smoothed.map(
      (width, i) => ((smoothed[i - 1] ?? width) + 2 * width + (smoothed[i + 1] ?? width)) / 4,
    );
  }
  const widthAt = (i: number) => smoothed[Math.min(i, smoothed.length - 1)] as number;
  for (let i = 0; i < stretch.length; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    places.push(widths.length);
    xy.push(b.x, b.y);
    widths.push(widthAt(i));
    if (i === stretch.length - 1) break;
    // Tight bends get points in between, on a curve through the ones around them.
    const bend = Math.abs((c.x - a.x) * (d.y - b.y) - (c.y - a.y) * (d.x - b.x));
    const long = Math.hypot(c.x - a.x, c.y - a.y) * Math.hypot(d.x - b.x, d.y - b.y);
    const extra = bend > 0.3 * long ? 3 : bend > 0.1 * long ? 1 : 0;
    for (let n = 1; n <= extra; n++) {
      const t = n / (extra + 1);
      xy.push(through(a.x, b.x, c.x, d.x, t), through(a.y, b.y, c.y, d.y, t));
      widths.push(widthAt(i) + (widthAt(i + 1) - widthAt(i)) * t);
    }
  }
  let from = 0;
  for (let i = 1; i <= stretch.length; i++) {
    const { ink, time } = at(from);
    if (i < stretch.length && at(i).ink === ink && i - from < PIECE) continue;
    // One step into the next piece, so that no seam shows.
    const to = places[Math.min(i, stretch.length - 1)] as number;
    shapes.of(ink).ribbon(time, xy, widths, places[from], to);
    from = i;
  }
}

/** A Catmull-Rom curve from `b` to `c`. */
const through = (a: number, b: number, c: number, d: number, t: number) =>
  b + (t / 2) * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

function drawRings({ passage, box, params, ink: inkOf, dial, reading, seed, unit }: ArtInput) {
  const get = reader(params);
  const count = Math.round(get('lines'));
  const force = get('force') / 100;
  const drift = get('drift') / 100;
  const turn = (get('turn') * Math.PI) / 180;
  const samples = 220;
  const grid = passage.grid(count, 48, reading, 0.004, 0.02 + (get('scale') / 100) * 0.09);
  const pan = passage.track(passage.map.balance, count, 0.01);
  const loud = passage.loudness(count);
  const noise = createNoise2D(createRandom(seed));

  // Growth only ever adds, so rings can crowd together but never cross.
  const growth = new Float64Array(count * samples);
  const total = new Float64Array(samples);
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    for (let s = 0; s < samples; s++) {
      const around = (s / samples) * TAU;
      const wander = drift * 0.9 * noise(Math.cos(around) * 0.8 + t * 0.7, Math.sin(around) * 0.8);
      // Bass grows downwards and treble upwards, the same on both sides, so the ends meet.
      const place = (1 - Math.cos(around + wander)) / 2;
      const level = grid.at(t, place);
      const side = 1 + (pan[i] as number) * 1.4 * Math.sin(around);
      const bark =
        1 + drift * 0.5 * noise(Math.cos(around) * 2.2 + 40, Math.sin(around) * 2.2 + t * 3);
      const grown =
        (0.16 * (1 - (dial('force', t) / 100) * 0.75) +
          (dial('force', t) / 100) * 1.5 * level * side) *
        bark;
      growth[i * samples + s] = grown;
      (total[s] as number) += grown;
    }
  }
  // A register that is nearly silent still grows some wood, or the trunk would pinch in two.
  const most = total.reduce((a, b) => Math.max(a, b), 0);
  const fewest = total.reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY);
  const share = 0.72 - 0.18 * force;
  const sapwood = Math.max(0, (share * most - fewest) / (1 - share)) / count;
  const radii = new Float64Array(samples);
  const rings: Float64Array[] = [];
  for (let i = 0; i < count; i++) {
    for (let s = 0; s < samples; s++) {
      (radii[s] as number) += (growth[i * samples + s] as number) + sapwood;
    }
    rings.push(Float64Array.from(radii));
  }
  const last = rings.at(-1) as Float64Array;
  let left = 0;
  let right = 0;
  let up = 0;
  let down = 0;
  last.forEach((radius, s) => {
    const around = (s / samples) * TAU + Math.PI / 2 + turn;
    left = Math.min(left, radius * Math.cos(around));
    right = Math.max(right, radius * Math.cos(around));
    up = Math.min(up, radius * Math.sin(around));
    down = Math.max(down, radius * Math.sin(around));
  });
  // Fit what grew, wherever it grew, and centre it.
  const fit = Math.min(box.width / (right - left || 1), box.height / (down - up || 1)) * 0.99;
  const cx = box.x + box.width / 2 - ((left + right) / 2) * fit;
  const cy = box.y + box.height / 2 - ((up + down) / 2) * fit;
  const weight = get('weight') * unit;
  const swell = get('swell') / 100;
  const lines = perInk(() => new Lines());
  const pitch = passage.track(passage.map.centroid, count);
  rings.forEach((ring, i) => {
    const t = i / Math.max(1, count - 1);
    const level = loud[i] as number;
    const ink = inkOf({ time: t, pitch: pitch[i] as number, level });
    // Thin years stay readable as lines instead of closing up.
    const inner = rings[i - 1];
    const room = inner
      ? (ring.reduce((sum, radius, s) => sum + radius - (inner[s] as number), 0) / samples) * fit
      : weight;
    const full = dial('weight', t) * unit * (1 - swell * 0.7 + swell * 2.4 * level ** 2);
    const collector = lines.of(ink).begin(Math.max(0.3 * unit, Math.min(full, room * 0.6)), t);
    for (let s = 0; s < samples; s++) {
      const around = (s / samples) * TAU + Math.PI / 2 + turn;
      const radius = (ring[s] as number) * fit;
      collector.to(cx + radius * Math.cos(around), cy + radius * Math.sin(around));
    }
  });
  return lines.layers({ smooth: true, closed: true });
}

function drawVeil({ passage, box, params, ink: inkOf, dial, reading, seed, unit }: ArtInput) {
  const get = reader(params);
  const count = Math.round(get('lines'));
  const force = get('force') / 100;
  const drift = get('drift') / 100;
  const scale = 0.6 + (1 - get('scale') / 100) * 2.6;
  const angle = (get('turn') * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const samples = 260;
  const grid = passage.grid(samples, 48, reading, 0.012 + 0.03 * (get('scale') / 100), 0.07);
  const noise = createNoise3D(createRandom(seed));
  const size = Math.min(box.width, box.height);
  const swell = get('swell') / 100;
  const mx = box.x + box.width / 2;
  const my = box.y + box.height / 2;
  const lines = perInk(() => new Lines());
  const tilt = Math.abs(sin);
  const w = box.width * (1 - tilt) + box.height * tilt;
  const h = box.height * (1 - tilt) + box.width * tilt;
  for (let i = 0; i < count; i++) {
    const v = count > 1 ? i / (count - 1) : 0.5;
    let ink: InkIndex | null = null;
    let block = -1;
    let collector: Lines | null = null;
    for (let s = 0; s <= samples; s++) {
      const u = s / samples;
      const level = grid.at(u, 1 - v);
      const fold = noise(u * scale, v * scale * 0.7, 0) * Math.PI * 1.5;
      const edge = ease(u / 0.05) * ease((1 - u) / 0.05);
      const push = size * (dial('force', u) / 100) * 0.62 * (0.12 * drift + level) * edge;
      const along = (u - 0.5) * w + push * Math.sin(fold) * 0.55;
      const across = (v - 0.5) * h * (1 - 0.3 * force) - push * Math.cos(fold) * 0.5;
      const x = mx + along * cos - across * sin;
      const y = my + along * sin + across * cos;
      const next = inkOf({ time: u, pitch: 1 - v, level });
      const nextBlock = Math.floor(s / 10);
      if (next !== ink || nextBlock !== block) {
        collector?.to(x, y);
        ink = next;
        block = nextBlock;
        collector = lines
          .of(ink)
          .begin(dial('weight', u) * unit * (1 - swell * 0.7 + swell * 2.6 * level), u);
      }
      collector?.to(x, y);
    }
  }
  return lines.layers();
}
