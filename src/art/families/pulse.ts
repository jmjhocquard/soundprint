import { BANDS, COLUMNS } from '../../audio/soundmap.ts';
import { Lines, perInk, Shapes } from '../geometry.ts';
import { loudParts, shaped } from '../levels.ts';
import type { Passage } from '../passage.ts';
import { sector } from '../polygon.ts';
import { clamp, type Family, reader } from '../types.ts';

const QUARTER = Math.PI / 2;
/** More modules than this only make grey. */
const MOST = 1024;

/** Beats of the passage: when the first one falls and how far apart they are, in shares of it. */
function beatsOf(passage: Passage): { first: number; every: number; count: number } | null {
  const { tempo } = passage.map;
  if (!tempo || passage.seconds <= 0) return null;
  const every = 60 / tempo.bpm / passage.seconds;
  // The tempo has no phase. The attacks have: this is where most of them agree.
  let [x, y] = [0, 0];
  for (const { time, strength } of passage.onsets()) {
    const turn = (time / every) * Math.PI * 2;
    x += strength * Math.cos(turn);
    y += strength * Math.sin(turn);
  }
  let first = (Math.atan2(y, x) / (Math.PI * 2)) * every;
  // A beat may start a little before the passage does.
  while (first < -0.12 * every) first += every;
  const count = Math.floor((1 - first) / every + 0.12);
  return count >= 2 ? { first, every, count } : null;
}

/** Mean energy of the lows, middles or highs between two moments of the passage. */
function energyOf(passage: Passage) {
  const { spectrum } = passage.map;
  const third = BANDS / 3;
  const sums = [0, 1, 2].map((register) => {
    const sum = new Float64Array(COLUMNS + 1);
    for (let c = 0; c < COLUMNS; c++) {
      let power = 0;
      for (let b = register * third; b < (register + 1) * third; b++) {
        power += (spectrum[c * BANDS + b] as number) ** 2;
      }
      sum[c + 1] = (sum[c] as number) + Math.sqrt(power / third);
    }
    return sum;
  });
  const { from, to } = passage.range;
  return (register: number, a: number, b: number): number => {
    const upTo = (time: number) => {
      const at = clamp(from + clamp(time) * (to - from)) * COLUMNS;
      const i = Math.min(COLUMNS - 1, Math.floor(at));
      const sum = sums[register] as Float64Array;
      return (sum[i] as number) + ((sum[i + 1] as number) - (sum[i] as number)) * (at - i);
    };
    const wide = (clamp(b) - clamp(a)) * (to - from) * COLUMNS;
    return wide > 1e-6 ? (upTo(b) - upTo(a)) / wide : 0;
  };
}

/** Beats laid out in rows, each a solid module. */
export const pulse: Family = {
  id: 'pulse',
  name: 'Pulse',
  hint: 'Each module is a beat, or an equal part of music without one. Its shapes follow lows, middles and highs.',
  forms: [
    {
      id: 'quarters',
      name: 'Quarters',
      hint: 'Quarter discs that turn from one module to the next, so neighbours complete each other.',
      marks: ['mark.density', 'mark.opacity'],
      start: {
        params: { merge: 2, group: 2, size: 100, gap: 0, turn: 1, least: 10 },
        reading: { floor: 0, contrast: 1 },
      },
    },
    {
      id: 'moons',
      name: 'Moons',
      hint: 'A moon for each module: as large as it is loud, full where the lows rule, thin where the highs do.',
      marks: ['mark.density', 'mark.opacity'],
      start: {
        params: { merge: 1, group: 2, size: 94, gap: 0, turn: 0, least: 12 },
        reading: { floor: 0, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'merge',
      label: 'Beats in a module',
      min: 1,
      max: 8,
      step: 1,
      hint: 'More beats together make fewer, larger modules.',
      vary: 0,
    },
    {
      id: 'group',
      label: 'Modules in a group',
      min: 2,
      max: 12,
      step: 1,
      hint: 'Each row holds whole groups.',
      vary: 0,
    },
    {
      id: 'size',
      label: 'Size',
      min: 40,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Size of the loudest shape in its module.',
      live: true,
    },
    {
      id: 'least',
      label: 'Smallest',
      min: 0,
      max: 80,
      step: 1,
      unit: '%',
      hint: 'Size of the quietest shape beside the loudest.',
      live: true,
    },
    {
      id: 'gap',
      label: 'Paper',
      min: 0,
      max: 60,
      step: 1,
      unit: '%',
      hint: 'Paper between the modules.',
    },
    {
      id: 'turn',
      label: 'Turning',
      min: 0,
      max: 3,
      step: 1,
      hint: 'Quarter turns from one module to the next.',
    },
  ],
  draw(input) {
    const { passage, box, form, ink: inkOf, dial, reading, unit } = input;
    if (passage.silent) return [];
    const get = reader(input.params);
    const beats = beatsOf(passage) ?? {
      first: 0,
      every: 1 / Math.max(16, Math.min(96, Math.round(passage.seconds / 0.6))),
      count: Math.max(16, Math.min(96, Math.round(passage.seconds / 0.6))),
    };
    let merge = Math.round(get('merge'));
    while (beats.count / merge > MOST) merge *= 2;
    const count = Math.max(1, Math.ceil(beats.count / merge));
    const every = beats.every * merge;

    // Whole groups in a row, as many as keep the modules closest to square.
    const group = Math.round(get('group'));
    let across = group;
    let best = Infinity;
    for (let n = 1; n * group < count + group; n++) {
      const rows = Math.ceil(count / (n * group));
      const shape = Math.abs(Math.log((box.width / (n * group) / (box.height / rows)) * 1));
      if (shape < best - 1e-9) {
        best = shape;
        across = n * group;
      }
    }
    const rows = Math.ceil(count / across);
    const cell = Math.min(box.width / across, box.height / rows);
    // Room left over goes between pairs, so that the shapes of a pair still meet.
    const spread = (index: number, total: number, room: number) => {
      const spare = room - total * cell;
      if (form === 'moons') return index * cell + (spare * (index + 0.5)) / total;
      const gutters = Math.ceil(total / 2) - 1;
      // No gutter is wider than a module, or a few of them would fall apart.
      const gutter = gutters > 0 ? Math.min(cell, spare / gutters) : 0;
      return index * cell + Math.floor(index / 2) * gutter + (spare - gutters * gutter) / 2;
    };
    const side = cell * (1 - get('gap') / 100);

    const energy = energyOf(passage);
    const levels = [0, 1, 2].map((register) => {
      const track = Float32Array.from({ length: count }, (_, i) =>
        energy(register, beats.first + i * every, beats.first + (i + 1) * every),
      );
      const sorted = Float32Array.from(track).sort();
      const most = sorted.at(-1) as number;
      const least = Math.min(sorted[Math.floor(sorted.length * 0.04)] as number, most * 0.8);
      return track.map((value) =>
        most > least ? shaped(Math.max(0, (value - least) / (most - least)), reading) : 0,
      );
    }) as [Float32Array, Float32Array, Float32Array];

    const loud = loudParts(passage, count, reading);
    const shapes = perInk(() => new Shapes());
    const rims = perInk(() => new Lines());
    const add = (time: number, register: number, level: number, outline: number[]) =>
      shapes.of(inkOf({ time, pitch: (register + 0.5) / 3, level })).add(time, outline);

    for (let i = 0; i < count; i++) {
      const time = clamp(beats.first + (i + 0.5) * every);
      const row = Math.floor(i / across);
      const column = i % across;
      const cx = box.x + spread(column, across, box.width) + cell / 2;
      const cy = box.y + spread(row, rows, box.height) + cell / 2;
      const [size, least] = [dial('size', time) / 100, dial('least', time) / 100];
      const level = levels.map((track) => track[i] as number);
      const [low, middle, high] = level.map((share) =>
        share <= 0.001 ? 0 : size * (least + (1 - least) * share),
      ) as [number, number, number];
      const turn = (column + row * 2) * Math.round(get('turn'));
      const [cos, sin] = [
        Math.round(Math.cos(turn * QUARTER)),
        Math.round(Math.sin(turn * QUARTER)),
      ];
      const place = (points: number[]) => {
        const out: number[] = [];
        for (let p = 0; p < points.length; p += 2) {
          const [x, y] = [
            (points[p] as number) * side - side / 2,
            (points[p + 1] as number) * side - side / 2,
          ];
          out.push(cx + x * cos - y * sin, cy + x * sin + y * cos);
        }
        return out;
      };
      if (form === 'moons') {
        const r = (dial('size', time) / 200) * side * Math.max(least, Math.sqrt(loud[i] as number));
        if (r < unit) continue;
        const [bass, treble] = [levels[0][i] as number, levels[2][i] as number];
        const full = bass + treble > 0 ? bass / (bass + treble) : 0.5;
        const mark = { time, level: loud[i] as number };
        const corners = Math.max(12, Math.ceil(Math.PI / Math.sqrt((0.24 * unit) / r) - 1e-6));
        // The dark side lies between half the rim and half an ellipse.
        const dark: number[] = [];
        for (let c = 0; c <= corners; c++) {
          const angle = QUARTER + (c / corners) * Math.PI;
          dark.push(r * Math.cos(angle), r * Math.sin(angle));
        }
        for (let c = 1; c < corners; c++) {
          const angle = QUARTER + (c / corners) * Math.PI;
          dark.push((1 - 2 * full) * r * Math.cos(angle), -r * Math.sin(angle));
        }
        const thin = Math.min(1.4 * unit, r / 3);
        const rim = rims.of(inkOf({ ...mark, pitch: 5 / 6 })).begin(thin, time);
        for (let c = 0; c <= corners; c++) {
          const angle = -QUARTER + (c / corners) * Math.PI;
          const [x, y] = [(r - thin / 2) * Math.cos(angle), (r - thin / 2) * Math.sin(angle)];
          rim.to(cx + x * cos - y * sin, cy + x * sin + y * cos);
        }
        if (full * r > 0.3 * unit) {
          const outline: number[] = [];
          for (let p = 0; p < dark.length; p += 2) {
            const [x, y] = [dark[p] as number, dark[p + 1] as number];
            outline.push(cx + x * cos - y * sin, cy + x * sin + y * cos);
          }
          shapes.of(inkOf({ ...mark, pitch: 1 / 6 })).add(time, outline);
        }
        continue;
      }
      const fine = (0.12 * unit) / side;
      const seam = (3 * unit) / side;
      // The middles sit in the corner, the lows go round them, the highs face them.
      const core = middle * 0.46;
      if (core * side > unit)
        add(time, 1, level[1] as number, place(sector(0, 0, 0, core, 0, QUARTER, fine)));
      const inner = core * side > unit ? core + seam : 0;
      if (low - inner > seam)
        add(time, 0, level[0] as number, place(sector(0, 0, inner, low, 0, QUARTER, fine)));
      const tip = high * 0.42;
      if (tip * side > unit)
        add(time, 2, level[2] as number, place([1, 1, 1 - tip, 1, 1, 1 - tip]));
    }
    return [...rims.layers(), ...shapes.layers()];
  },
};
