import { between } from '../features.ts';
import { perInk, Shapes } from '../geometry.ts';
import { shaped } from '../levels.ts';
import { clamp, ease, type Family, lerp, reader } from '../types.ts';

/** Registers as bands of colour that overtake each other. Time runs along the longer side. */
export const ribbon: Family = {
  id: 'ribbon',
  name: 'Ribbon',
  hint: 'Each ribbon is a register. It moves up as it takes over and passes over or under the others.',
  forms: [
    {
      id: 'braid',
      name: 'Braid',
      hint: 'Wide striped bands, thick where their register is strong.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { bands: 5, stages: 11, stripes: 3, weight: 90, least: 34, clear: 5, glide: 100 },
        reading: { floor: 0, contrast: 1 },
      },
    },
    {
      id: 'river',
      name: 'River',
      hint: 'Side by side instead of crossing. Every register pushes the others apart as it swells.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { bands: 7, stages: 30, stripes: 2, weight: 100, least: 4, clear: 5 },
        reading: { floor: 0, contrast: 1.2 },
      },
    },
  ],
  params: [
    { id: 'bands', label: 'Ribbons', min: 2, max: 12, step: 1, hint: 'How many registers.' },
    {
      id: 'stripes',
      label: 'Stripes',
      min: 1,
      max: 9,
      step: 1,
      hint: 'How many lines make one ribbon.',
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 10,
      max: 108,
      step: 1,
      unit: '%',
      hint: 'Widest ribbon, as a share of its lane.',
      live: true,
    },
    {
      id: 'least',
      label: 'Thinnest',
      min: 2,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Width of a quiet ribbon beside a loud one.',
      live: true,
    },
    {
      id: 'stages',
      label: 'Stages',
      min: 3,
      max: 48,
      step: 1,
      hint: 'How often neighbours may change places.',
      vary: 0.08,
    },
    {
      id: 'clear',
      label: 'Paper at crossings',
      min: 0,
      max: 18,
      step: 0.1,
      hint: 'Paper left where one ribbon passes under another.',
      vary: 0.05,
    },
    {
      id: 'glide',
      label: 'Crossing',
      min: 20,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Long, slanted crossings or short, steep ones.',
      forms: ['braid'],
    },
  ],
  draw(input) {
    const { passage, box, form, ink: inkOf, dial, reading, unit } = input;
    if (passage.silent) return [];
    const get = reader(input.params);
    const down = box.height > box.width;
    const length = down ? box.height : box.width;
    const across = down ? box.width : box.height;
    const bands = Math.round(get('bands'));
    const stripes = Math.round(get('stripes'));
    // A crossing much shorter than its lane is wide would run into the next one.
    const room = form === 'braid' ? (length / across) * bands * 2.4 : Infinity;
    // Past the knee the slider goes on more slowly, so that it is never dead before its end.
    const knee = Math.max(Math.min(11, room), room * 0.65);
    const asked = get('stages');
    const eased = asked <= knee ? asked : knee + ((asked - knee) / (48 - knee)) * (room - knee);
    const stages = Math.max(3, Math.round(form === 'braid' && room < 48 ? eased : asked));
    const samples = Math.max(stages * 24, Math.round(clamp(length / across, 1, 3) * 420));
    const glide = form === 'braid' ? get('glide') / 100 : 1;

    // Each register against its own quiet and loud end, so that all of them get to lead.
    const grid = passage.whole.grid(samples, bands, { floor: 0, contrast: 1 }, 0.35 / stages, 0);
    const energy = Array.from({ length: bands }, (_, k) => {
      const track = grid.values.slice(k * samples, (k + 1) * samples);
      const sorted = Float32Array.from(track).sort();
      const low = sorted[Math.floor(samples * 0.03)] as number;
      const high = sorted[Math.floor(samples * 0.97)] as number;
      const span = Math.max(0.06, high - low);
      return track.map((value) => clamp((value - low) / span));
    });

    // Neighbours change places where the lower one has grown stronger. Only every
    // other pair may do so at a time, so each crossing is between two ribbons.
    const lane = across / bands;
    const order = Array.from({ length: bands }, (_, k) => k);
    /** Lane of each ribbon at each stage. */
    const lanes = [Int32Array.from(order)];
    const above = Array.from({ length: bands }, () => [] as { by: number; stage: number }[]);
    for (let stage = 1; stage < stages; stage++) {
      const at = Math.min(samples - 1, Math.round((stage / stages) * samples));
      for (let l = stage % 2; l + 1 < bands; l += 2) {
        const [a, b] = [order[l] as number, order[l + 1] as number];
        if (form === 'river' || (energy[a]?.[at] as number) < (energy[b]?.[at] as number) + 0.02)
          continue;
        order[l] = b;
        order[l + 1] = a;
        // Over at one crossing, under at the next, as in a woven band.
        const [top, under] = l % 2 ? [a, b] : [b, a];
        above[under]?.push({ by: top, stage });
      }
      const now = new Int32Array(bands);
      order.forEach((k, l) => {
        now[k] = l;
      });
      lanes.push(now);
    }
    const middle = Array.from({ length: bands }, (_, k) =>
      Float32Array.from({ length: samples }, (_, s) => {
        const at = (s / (samples - 1)) * stages - 0.5;
        const stage = Math.max(0, Math.min(stages - 2, Math.floor(at)));
        const from = lanes[stage]?.[k] as number;
        const to = lanes[Math.min(stages - 1, stage + 1)]?.[k] as number;
        const share = ease((clamp(at - stage) - 0.5) / glide + 0.5);
        return across - (lerp(from, to, share) + 0.5) * lane;
      }),
    );
    const half = Array.from({ length: bands }, (_, k) => {
      const read = between(energy[k] as Float32Array);
      return Float32Array.from({ length: samples }, (_, s) => {
        const t = (s + 0.5) / samples;
        const least = dial('least', t) / 100;
        const level = shaped(read(t), reading) * passage.heard(t);
        return (lane / 2) * (dial('weight', t) / 100) * (least + (1 - least) * level);
      });
    });
    if (form === 'river') {
      // From the middle of the frame outwards, so that both banks move.
      const clear = get('clear') * unit;
      for (let s = 0; s < samples; s++) {
        let at = 0;
        for (let k = 0; k < bands; k++) at += (half[k]?.[s] as number) * 2 + clear;
        at = (across + at - clear) / 2;
        for (let k = 0; k < bands; k++) {
          const wide = half[k]?.[s] as number;
          (middle[k] as Float32Array)[s] = at - wide;
          at -= wide * 2 + clear;
        }
      }
    }
    const step = length / (samples - 1);
    /**
     * A line beside a ribbon's middle, `out` half widths and a gap away from it,
     * read straight across again. Crossing bands keep their width where they slant.
     */
    const beside = (k: number, out: number, gap: number): Float32Array => {
      const [centre, wide] = [middle[k], half[k]] as [Float32Array, Float32Array];
      const straight = centre.map((side, s) => side + out * (wide[s] as number) + gap);
      if (form === 'river') return straight;
      const line = new Float32Array(samples).fill(Number.NaN);
      // Inside a tight bend the line would loop. The outermost part of it is the edge.
      const outer = out + gap > 0 ? Math.max : Math.min;
      let [lastAt, lastSide] = [0, straight[0] as number];
      for (let s = 0; s < samples; s++) {
        const [a, b] = [Math.max(0, s - 1), Math.min(samples - 1, s + 1)];
        const slope = ((centre[b] as number) - (centre[a] as number)) / ((b - a) * step);
        const far = out * (wide[s] as number) + gap;
        const long = Math.hypot(1, slope);
        const at = s - (far * slope) / long / step;
        const side = (centre[s] as number) + far / long;
        const [from, to] = [Math.min(lastAt, at), Math.max(lastAt, at)];
        for (let c = Math.max(0, Math.ceil(from)); c <= Math.min(samples - 1, to); c++) {
          const here = to > from ? lerp(lastSide, side, (c - lastAt) / (at - lastAt)) : side;
          line[c] = Number.isNaN(line[c]) ? here : outer(line[c] as number, here);
        }
        [lastAt, lastSide] = [at, side];
      }
      return line.map((side, s) => (Number.isNaN(side) ? (straight[s] as number) : side));
    };

    const clear = get('clear') * unit;
    const rims = middle.map((_, k) => [beside(k, -1, -clear), beside(k, 1, clear)]);
    const shapes = perInk(() => new Shapes());
    const long = Math.max(24, Math.round(samples / 24));
    const put = (out: number[], s: number, side: number) => {
      const at = clamp(side, 0, across);
      if (down) out.push(box.x + at, box.y + s * step);
      else out.push(box.x + s * step, box.y + at);
    };
    for (let k = 0; k < bands; k++) {
      // What the ribbons above leave free, column by column.
      const free = (s: number, low: number, high: number): [number, number][] => {
        let parts: [number, number][] = [[low, high]];
        for (const { by, stage } of above[k] ?? []) {
          if (Math.abs((s / (samples - 1)) * stages - stage) >= 1) continue;
          const [from, to] = [rims[by]?.[0]?.[s] as number, rims[by]?.[1]?.[s] as number];
          parts = parts.flatMap(([a, b]): [number, number][] => {
            if (to <= a || from >= b) return [[a, b]];
            const rest: [number, number][] = [];
            if (from > a) rest.push([a, from]);
            if (to < b) rest.push([to, b]);
            return rest;
          });
        }
        return parts.filter(([a, b]) => b - a > 0.15 * unit);
      };
      for (let q = 0; q < stripes; q++) {
        const share = 1 / stripes;
        const thin = stripes === 1 ? 0 : 0.18 * share;
        const [a, b] = [q * share + thin, (q + 1) * share - thin].map((v) => v * 2 - 1) as [
          number,
          number,
        ];
        const [upper, lower] = [beside(k, a, 0), beside(k, b, 0)];
        let open: { from: number; top: number[]; bottom: number[] }[] = [];
        const close = (piece: { from: number; top: number[]; bottom: number[] }) => {
          const count = piece.top.length;
          if (count < 2) return;
          const outline: number[] = [];
          for (let i = 0; i < count; i++) put(outline, piece.from + i, piece.top[i] as number);
          for (let i = count - 1; i >= 0; i--) {
            put(outline, piece.from + i, piece.bottom[i] as number);
          }
          const time = clamp((piece.from + (count - 1) / 2) / (samples - 1));
          const level = energy[k]?.[Math.round(time * (samples - 1))] as number;
          shapes.of(inkOf({ time, pitch: (k + 0.5) / bands, level })).add(time, outline);
        };
        for (let s = 0; s < samples; s++) {
          const parts = free(s, upper[s] as number, lower[s] as number);
          const still: typeof open = [];
          const used = new Set<number>();
          for (const piece of open) {
            const [top, bottom] = [piece.top.at(-1) as number, piece.bottom.at(-1) as number];
            const found = parts.findIndex(
              ([low, high], i) => !used.has(i) && low < bottom && high > top,
            );
            if (found < 0) {
              close(piece);
              continue;
            }
            used.add(found);
            const [low, high] = parts[found] as [number, number];
            piece.top.push(low);
            piece.bottom.push(high);
            // Long bands are cut in pieces, so playback can follow them.
            if (piece.top.length > long && s % long === 0) {
              close(piece);
              // One step of overlap, or a hair of paper shows between the pieces.
              still.push({ from: s - 1, top: [top, low], bottom: [bottom, high] });
            } else still.push(piece);
          }
          parts.forEach(([low, high], i) => {
            if (!used.has(i)) still.push({ from: s, top: [low], bottom: [high] });
          });
          open = still;
        }
        open.forEach(close);
      }
    }
    return shapes.layers();
  },
};
