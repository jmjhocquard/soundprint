import { apart } from '../cuts.ts';
import { type InkIndex, perInk, Shapes } from '../geometry.ts';
import { type Frame, frameOf, spreadPitch, toPage } from '../local.ts';
import type { Landmark } from '../passage.ts';
import { type ArtInput, clamp, ease, type Family, lerp, reader } from '../types.ts';

const RIGHT = Math.PI / 2;

/** Tone from lines alone, laid over each other in more directions as it gets darker. */
export const hatch: Family = {
  id: 'hatch',
  name: 'Hatch',
  hint: 'An etching: forms made by the sound, shaded with lines that follow them.',
  forms: [
    {
      id: 'vessels',
      name: 'Vessels',
      hint: 'Pots turned from the music, first sound at the foot. They are wide where it is loud.',
      moves: 'levels',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { pieces: 4, lines: 8.5, weight: 58, light: 32, shade: 52, belly: 80 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
    {
      id: 'spheres',
      name: 'Spheres',
      hint: 'Strong moments are balls, as large as they are strong. They fall where they sound and pile up.',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { figures: 11, size: 100, lines: 7, weight: 62, light: 34, shade: 50 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'pieces',
      label: 'Vessels',
      min: 1,
      max: 12,
      step: 1,
      hint: 'Equal parts of the music, one vessel each.',
      forms: ['vessels'],
    },
    {
      id: 'lines',
      label: 'Line gap',
      min: 4,
      max: 20,
      step: 0.5,
      hint: 'Distance from one line to the next.',
      vary: 0.06,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 15,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Heaviest line, as a share of the gap.',
      vary: 0.08,
      live: true,
    },
    {
      id: 'light',
      label: 'Light',
      min: -80,
      max: 80,
      step: 1,
      unit: '°',
      hint: 'Where the light comes from: left, front or right.',
      vary: 0.2,
    },
    {
      id: 'shade',
      label: 'Shade',
      min: 5,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How dark it gets, and how many layers of lines cross.',
      live: true,
    },
    {
      id: 'belly',
      label: 'Belly',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Difference between the wide and the narrow parts.',
      forms: ['vessels'],
      live: true,
    },
    {
      id: 'figures',
      label: 'Balls',
      min: 1,
      max: 40,
      step: 1,
      hint: 'How many of the strongest moments become one.',
      forms: ['spheres'],
    },
    {
      id: 'size',
      label: 'Size',
      min: 40,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Size of the balls, as a share of what the sheet can hold.',
      forms: ['spheres'],
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const shapes = perInk(() => new Shapes());
    if (input.form === 'vessels') throwVessels(input, frame, shapes);
    else drawSpheres(input, frame, shapes);
    return toPage(shapes.layers(), input.box, input.unit, frame);
  },
};

type Sink = ReturnType<typeof perInk<Shapes>>;

interface Step {
  x: number;
  y: number;
  /** 0 light to 1 dark, before this layer takes its share. */
  dark: number;
  time: number;
  ink: InkIndex;
}

/** What one layer of lines prints for a tone. Later layers only start in darker places. */
const layerTone = (dark: number, from: number) => ease((dark - from) / 0.42);

/** One etched line: it swells with the tone, and lifts off the plate where there is none. */
function etch(
  shapes: Sink,
  count: number,
  at: (index: number) => Step,
  width: (step: Step) => number,
  piece = 24,
): void {
  let xy: number[] = [];
  let widths: number[] = [];
  let first: Step | null = null;
  const flush = () => {
    if (first && widths.length > 1) shapes.of(first.ink).ribbon(first.time, xy, widths);
    [xy, widths, first] = [[], [], null];
  };
  for (let i = 0; i < count; i++) {
    const step = at(i);
    const own = width(step);
    if (own < 0.32) {
      // Ends run out to a point instead of stopping.
      if (first) {
        xy.push(step.x, step.y);
        widths.push(0.1);
      }
      flush();
      continue;
    }
    xy.push(step.x, step.y);
    widths.push(own);
    if (first && (step.ink !== (first as Step).ink || widths.length > piece)) {
      flush();
      xy.push(step.x, step.y);
      widths.push(own);
    }
    first ??= step;
  }
  flush();
}

function throwVessels(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const count = Math.round(get('pieces'));
  // As many side by side as leaves each about half again as tall as it is wide.
  let columns = 1;
  let best = 0;
  for (let c = 1; c <= count; c++) {
    const size = Math.min((frame.width / c) * 1.5, frame.height / Math.ceil(count / c));
    if (size > best) [best, columns] = [size, c];
  }
  const rows = Math.ceil(count / columns);
  const [slot, shelf] = [frame.width / columns, frame.height / rows];
  const gap = Math.max(get('lines'), Math.sqrt((frame.width * frame.height) / 60_000));
  const light = (get('light') * Math.PI) / 180;
  // From the front, a little above, on the side that was asked for.
  const [lx, ly, lz] = [-Math.sin(light) * 0.9, 0.38, Math.cos(light) * 0.9];
  const tilt = 0.2;

  // How bright each moment is, between the dullest and the brightest of the passage.
  const tones = passage.track(passage.map.centroid, 256, 0.012);
  const [dull, bright] = [Math.min(...tones), Math.max(...tones)];
  const toneAt = (time: number) =>
    ((tones[Math.min(255, Math.floor(time * 256))] as number) - dull) /
    Math.max(0.1, bright - dull);

  for (let n = 0; n < count; n++) {
    const [from, to] = [n / count, (n + 1) / count];
    const part = passage.whole.part(from, to);
    // It rises from its shelf while it is heard, and sinks back afterwards.
    let grown = 0;
    for (let i = 0; i < 24; i++) {
      grown = Math.max(grown, passage.heard(lerp(from, to, (i + 0.5) / 24)));
    }
    if (grown < 0.02) continue;
    const loud = part.loudness(120, 0.035);
    const low = part.grid(120, 3, reading, 0.03);
    const [least, most] = [Math.min(...loud), Math.max(...loud)];
    if (most <= 0) continue;
    const radius = Math.min(slot * 0.43, shelf * 0.4) * grown;
    const tall = Math.min(shelf * 0.95 * grown - radius * tilt * 2, radius * 3.9);
    const cx = ((n % columns) + 0.5) * slot;
    const floor = (Math.floor(n / columns) + 1) * shelf - radius * tilt - 1;
    const timeAt = (v: number) => lerp(from, to, clamp(v));
    const profile = Float32Array.from({ length: 121 }, (_, i) => {
      const v = i / 120;
      const k = Math.min(119, i);
      const swell = ((loud[k] as number) - least) / Math.max(0.1, most - least);
      const wide = (0.72 * swell + 0.28 * (low.values[k] as number)) * passage.heard(timeAt(v));
      const belly = dial('belly', timeAt(v)) / 100;
      // A foot to stand on and a lip, whatever the music does at its ends.
      const foot = lerp(0.62, 1, ease(v / 0.2));
      const lip = 1 + 0.12 * ease((v - 0.93) / 0.07);
      return radius * lerp(0.74, lerp(0.24, 0.92, wide), belly) * foot * lip;
    });
    const wide = (v: number) => {
      const at = clamp(v) * 120;
      const i = Math.min(119, Math.floor(at));
      return lerp(profile[i] as number, profile[i + 1] as number, at - i);
    };
    /** A place on the front of the vessel: up from 0 to 1, around from -1 to 1. */
    const at = (v: number, around: number): Step => {
      const angle = around * RIGHT;
      const r = wide(v);
      const slope = (wide(v + 0.015) - wide(v - 0.015)) / (0.03 * tall);
      const long = Math.hypot(1, slope);
      const shine = (Math.sin(angle) * lx + Math.cos(angle) * lz - slope * ly) / long;
      // Light comes back from the table onto the edge in the shade.
      const back = 0.24 * ease((Math.abs(around) - 0.72) / 0.28);
      const time = timeAt(v);
      const dark = clamp(1 - Math.max(0, shine) - back);
      const level = clamp(r / radius);
      return {
        x: cx + Math.sin(angle) * r,
        y: floor - v * tall + Math.cos(angle) * r * tilt,
        dark,
        time,
        ink: inkOf({ time, pitch: toneAt(time), level }),
      };
    };
    const swell = (start: number, share: number) => (step: Step) => {
      const shade = dial('shade', step.time) / 50;
      return gap * (dial('weight', step.time) / 100) * share * layerTone(step.dark * shade, start);
    };

    const turns = Math.max(14, Math.ceil((radius * Math.PI) / 18));
    const rings = Math.max(4, Math.round(tall / gap));
    for (let i = 0; i <= rings; i++) {
      etch(shapes, turns + 1, (k) => at(i / rings, (k / turns) * 2 - 1), swell(0.12, 1), 60);
    }
    const uprights = Math.max(6, Math.round((radius * 2.6) / gap));
    const steps = Math.max(24, Math.ceil(tall / 13));
    for (let i = 1; i < uprights; i++) {
      const around = (i / uprights) * 2 - 1;
      etch(shapes, steps + 1, (k) => at(k / steps, around), swell(0.46, 0.8));
    }
    // Two sets of slanting lines cross in the darkest parts.
    for (const [turn, start] of [
      [1, 0.62],
      [-1, 0.78],
    ] as const) {
      const reach = tall / radius / 1.6;
      for (let i = 0; i < uprights * (1 + reach / 2); i++) {
        const first = -1 - reach + (i / uprights) * 2;
        etch(
          shapes,
          steps + 1,
          (k) => {
            const around = turn * (first + (k / steps) * reach);
            const step = at(k / steps, clamp(around, -1, 1));
            return Math.abs(around) > 1 ? { ...step, dark: 0 } : step;
          },
          swell(start, 0.7),
        );
      }
    }
    outline(at, shapes, dial);

    // Inside, seen over the lip: the wall on the side of the light is the dark one.
    const lip = wide(1);
    const inner = Math.max(2, Math.round((lip * tilt * 2) / (gap * 0.55)));
    for (let i = 1; i < inner; i++) {
      const down = (i / inner) * 2 - 1;
      const reach = Math.sqrt(1 - down * down) * lip;
      etch(
        shapes,
        25,
        (k) => {
          const across = k / 12 - 1;
          const time = timeAt(1);
          return {
            ...{ x: cx + across * reach, y: floor - tall + down * lip * tilt, time },
            dark: clamp(
              0.72 - across * Math.sign(lx) * -0.35 * Math.abs(Math.sin(light)) - down * 0.2,
            ),
            ink: inkOf({ time, pitch: toneAt(time), level: clamp(lip / radius) }),
          };
        },
        swell(0.1, 0.62),
        60,
      );
    }

    // The shadow on the table starts where the vessel ends.
    const foot = wide(0);
    const side = lx < 0 ? 1 : -1;
    const lines = Math.max(3, Math.round((foot * tilt * 2) / (gap * 0.8)));
    for (let i = 0; i <= lines; i++) {
      const down = (i / lines) * 2 - 1;
      const y = floor + down * foot * tilt;
      const body = Math.max(
        foot * Math.sqrt(1 - down * down),
        down < 0 ? wide((floor - y) / tall) : 0,
      );
      const room = (side > 0 ? slot * 0.5 : slot * 0.5) - body - 2;
      const reach = Math.min(room, foot * (1.5 - down * 0.5) * Math.sqrt(1.02 - down * down));
      if (reach < gap) continue;
      etch(
        shapes,
        13,
        (k) => ({
          ...{ x: cx + side * (body + (k / 12) * reach), y, time: from },
          dark: 0.62 * (1 - k / 12) + 0.12,
          ink: inkOf({ time: from, pitch: 0, level: 1 }),
        }),
        swell(0.08, 0.7),
        60,
      );
    }
  }
}

/** Both edges and the lip, in a line that never quite disappears. */
function outline(
  at: (v: number, around: number) => Step,
  shapes: Sink,
  dial: ArtInput['dial'],
): void {
  const width = (step: Step) => 0.7 + (dial('weight', step.time) / 100) * (0.6 + step.dark);
  for (const side of [-1, 1]) etch(shapes, 91, (k) => at(k / 90, side), width);
  etch(shapes, 49, (k) => at(0, k / 24 - 1), width, 60);
  const [left, right] = [at(1, -1), at(1, 1)];
  const [cx, reach] = [(left.x + right.x) / 2, (right.x - left.x) / 2];
  etch(
    shapes,
    65,
    (k) => {
      const angle = (k / 32) * Math.PI;
      return {
        ...left,
        x: cx + Math.cos(angle) * reach,
        y: left.y + Math.sin(angle) * reach * 0.2,
      };
    },
    width,
    80,
  );
}

interface Ball {
  x: number;
  y: number;
  radius: number;
  time: number;
  pitch: number;
  strength: number;
}

/**
 * Drops the strongest moments one after another where they sound, and lets each
 * roll down until it lies on the ground or between two others.
 */
function heapOf({ passage, params }: ArtInput, frame: Frame, ground: number, side: number): Ball[] {
  const get = reader(params);
  const moments = apart(passage, Math.round(get('figures')));
  if (!moments.length) return [];
  const spread = spreadPitch(moments);
  const ranks = new Map(moments.map((moment, i) => [moment, i]));
  const sizeOf = (moment: Landmark) =>
    lerp(1, 0.16, ((ranks.get(moment) as number) / Math.max(5, moments.length)) ** 0.5) *
    lerp(0.72, 1, moment.strength);
  const order = [...moments].sort((a, b) => a.time - b.time);

  const settle = (scale: number): Ball[] => {
    const balls: Ball[] = [];
    for (const moment of order) {
      const radius = sizeOf(moment) * scale;
      // The shadows need a little room on the side away from the light.
      const room = frame.short * 0.05;
      const low = radius + (side < 0 ? room : 3);
      const high = frame.width - radius - (side > 0 ? room : 3);
      const start = clamp(moment.time * frame.width, low, high);
      // Every place where it could rest: on the ground, against a side, or in a hollow.
      const spots: [number, number][] = [];
      const height = (x: number) => {
        let y = ground - radius;
        for (const other of balls) {
          const near = radius + other.radius;
          const off = Math.abs(x - other.x);
          if (off < near) y = Math.min(y, other.y - Math.sqrt(near * near - off * off));
        }
        return y;
      };
      const steps = 240;
      for (let i = 0; i <= steps; i++) {
        const x = lerp(low, high, i / steps);
        spots.push([x, height(x)]);
      }
      let at = Math.round(clamp((start - low) / Math.max(1e-6, high - low)) * steps);
      for (let moved = 0; moved < steps; moved++) {
        const own = spots[at]?.[1] as number;
        const [left, right] = [spots[at - 1]?.[1] ?? -Infinity, spots[at + 1]?.[1] ?? -Infinity];
        if (left <= own + 1e-6 && right <= own + 1e-6) break;
        at += left > right ? -1 : 1;
      }
      const [x, y] = spots[at] as [number, number];
      const { time, pitch, strength } = moment;
      balls.push({ x, y, radius, time, pitch: spread(pitch), strength });
    }
    return balls;
  };
  // As large as the sheet allows once they have all come to rest.
  let [small, large] = [0, frame.short * 0.5];
  const most = frame.width * 0.33;
  for (let i = 0; i < 12; i++) {
    const scale = (small + large) / 2;
    const top = Math.min(...settle(scale).map(({ y, radius }) => y - radius));
    if (top >= frame.height * 0.15 && scale <= Math.max(most, frame.short * 0.2)) small = scale;
    else large = scale;
  }
  return settle(small * (get('size') / 100));
}

/** Balls in a heap, shaded with circles that run around them. They stand in each other's light. */
function drawSpheres(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { dial, ink: inkOf } = input;
  const get = reader(input.params);
  const gap = Math.max(get('lines'), Math.sqrt((frame.width * frame.height) / 60_000));
  const light = (get('light') * Math.PI) / 180;
  const ground = frame.height - Math.min(frame.height * 0.03, 40);
  const balls = heapOf(input, frame, ground, light > 0 ? 1 : -1);
  // Towards the light: from the asked side, from above and from the front.
  const [lx, ly, lz] = [-Math.sin(light) * 0.86, -0.5, Math.cos(light) * 0.86];
  const long = Math.hypot(lx, ly, lz);
  const [sx, sy, sz] = [lx / long, ly / long, lz / long];
  /** How much of the light another ball takes away from a place, 0 to 1. */
  const blocked = (own: Ball, x: number, y: number, z: number) => {
    let most = 0;
    for (const other of balls) {
      if (other === own) continue;
      const [ox, oy] = [other.x - x, other.y - y];
      const along = ox * sx + oy * sy - z * sz;
      if (along <= 0) continue;
      const off = Math.sqrt(Math.max(0, ox * ox + oy * oy + z * z - along * along));
      most = Math.max(most, ease((other.radius * 1.12 - off) / (other.radius * 0.24)));
    }
    return most;
  };

  for (const ball of balls) {
    const { x: cx, y: cy, radius, time, pitch, strength } = ball;
    const ink = inkOf({ time, pitch, level: strength });
    const shade = dial('shade', time) / 50;
    const most = gap * (dial('weight', time) / 100);
    const swell = (from: number, share: number) => (step: Step) =>
      most * share * layerTone(step.dark * shade, from);

    // Each layer is a set of circles around an axis of its own. The first axis leans to the light.
    for (const [turn, lean, from, share] of [
      [pitch * 1.6 - 0.8, 0.5, 0.14, 1],
      [pitch * 1.6 + 0.75, 0.42, 0.46, 0.85],
      [pitch * 1.6 - 1.9, 0.3, 0.66, 0.75],
    ] as const) {
      const axis = [
        Math.sin(turn) * Math.cos(lean),
        -Math.cos(turn) * Math.cos(lean),
        Math.sin(lean),
      ];
      const [ax, ay, az] = axis as [number, number, number];
      // Two directions square to the axis.
      const flat = Math.hypot(ax, ay);
      const [ux, uy] = [-ay / flat, ax / flat];
      const [vx, vy, vz] = [-uy * az, ux * az, uy * ax - ux * ay];
      const count = Math.max(4, Math.round((Math.PI * radius) / gap));
      const steps = Math.max(20, Math.ceil((radius * Math.PI * 2) / 20));
      for (let i = 1; i < count; i++) {
        const up = (i / count) * Math.PI;
        const [ring, high] = [Math.sin(up), Math.cos(up)];
        // Starts at the back, so that the visible part is one line.
        const begin = Math.atan2(-vz, 0);
        etch(
          shapes,
          steps + 1,
          (k) => {
            const angle = begin + (k / steps) * Math.PI * 2;
            const [c, s] = [Math.cos(angle) * ring, Math.sin(angle) * ring];
            const nx = ax * high + ux * c + vx * s;
            const ny = ay * high + uy * c + vy * s;
            const nz = az * high + vz * s;
            const rim = 0.22 * ease((0.45 - nz) / 0.45);
            const [x, y] = [cx + nx * radius, cy + ny * radius];
            if (nz <= 0) return { x, y, dark: 0, time, ink };
            const lit = Math.max(0, nx * sx + ny * sy + nz * sz);
            const kept = lit > 0 ? lit * (1 - 0.8 * blocked(ball, x, y, nz * radius)) : 0;
            return { x, y, dark: clamp(1.02 - kept * 1.22 - rim), time, ink };
          },
          swell(from, share),
          60,
        );
      }
    }
    const edge = 0.7 + 0.012 * most * gap;
    const round = Math.max(32, Math.ceil(radius / 3));
    etch(
      shapes,
      round + 1,
      (k) => {
        const angle = (k / round) * Math.PI * 2;
        const [nx, ny] = [Math.cos(angle), Math.sin(angle)];
        const dark = clamp(1 - (nx * sx + ny * sy) * 1.4);
        return { x: cx + nx * radius, y: cy + ny * radius, dark, time, ink };
      },
      // The edge is thinnest on the side of the light.
      (step) => edge * (0.7 + 1.5 * ease((step.dark - 0.1) / 0.8)),
      200,
    );
  }

  // The ground under the heap: level lines, dark where a ball stands and where its shadow falls.
  const lines = Math.max(3, Math.floor((frame.height - ground) / (gap * 0.9)));
  const side = -Math.sign(sx || 1);
  const steps = Math.max(40, Math.ceil(frame.width / 9));
  for (let i = 0; i <= lines; i++) {
    const down = i / lines;
    const y = lerp(ground, frame.height - 1 - gap * 0.45, down);
    etch(
      shapes,
      steps + 1,
      (k) => {
        const x = lerp(1, frame.width - 1, k / steps);
        let dark = 0;
        let nearest: Ball | undefined;
        for (const ball of balls) {
          const lift = ground - ball.y - ball.radius;
          const reach = ball.radius * (0.75 + down * 0.35);
          const off = Math.abs(x - ball.x - side * ball.radius * (0.25 + 0.55 * down)) / reach;
          const own =
            (0.95 - 0.55 * down) * ease((1.15 - off) / 0.6) * clamp(1 - lift / frame.short);
          if (own > dark) [dark, nearest] = [own, ball];
        }
        const time = nearest?.time ?? clamp(x / frame.width);
        return { x, y, dark, time, ink: inkOf({ time, pitch: 0, level: 0.5 }) };
      },
      (step) => gap * (dial('weight', step.time) / 100) * 0.9 * layerTone(step.dark, 0.12),
      60,
    );
  }
}
