import { type InkIndex, Lines, perInk, Shapes } from '../geometry.ts';
import { Horizon } from '../horizon.ts';
import { clamp, ease, type Family, lerp, reader } from '../types.ts';

const TAU = Math.PI * 2;

/** Time wound around a centre. */
export const orbit: Family = {
  id: 'orbit',
  name: 'Orbit',
  hint: 'Time wound around a centre, like the groove of a record.',
  forms: [
    {
      id: 'groove',
      name: 'Groove',
      hint: 'One spiral from first sound to last. Loud parts swell.',
      moves: 'levels',
      marks: ['mark.opacity'],
    },
    {
      id: 'halo',
      name: 'Halo',
      hint: 'One turn is the whole passage. Each ring is a register.',
      marks: ['mark.weight', 'mark.opacity'],
    },
    {
      id: 'needles',
      name: 'Needles',
      hint: 'Each spoke is a moment, thick where it is loud.',
      moves: 'levels',
      marks: ['mark.turn', 'mark.size', 'mark.density', 'mark.opacity'],
    },
  ],
  params: [
    {
      id: 'turns',
      label: 'Density',
      min: 8,
      max: 120,
      step: 1,
      hint: 'Turns, rings, or spokes in fours.',
    },
    {
      id: 'relief',
      label: 'Relief',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far sound pushes the lines out.',
      vary: 0.25,
      live: true,
    },
    {
      id: 'size',
      label: 'Size',
      min: 30,
      max: 200,
      step: 1,
      unit: '%',
      hint: 'Above 100% it runs off the sheet.',
      vary: 0.08,
    },
    {
      id: 'hole',
      label: 'Centre',
      min: 0,
      max: 80,
      step: 1,
      unit: '%',
      hint: 'Open space in the middle.',
    },
    {
      id: 'sweep',
      label: 'Sweep',
      min: 60,
      max: 360,
      step: 1,
      unit: '°',
      hint: 'How much of the circle is used.',
      vary: 0.0,
      forms: ['halo', 'needles'],
    },
    {
      id: 'turn',
      label: 'Rotation',
      min: -180,
      max: 180,
      step: 1,
      unit: '°',
      hint: 'Where time starts.',
      vary: 0.5,
    },
    {
      id: 'x',
      label: 'Across',
      min: -60,
      max: 60,
      step: 1,
      unit: '%',
      hint: 'Moves the centre sideways.',
      vary: 0.16,
    },
    {
      id: 'y',
      label: 'Down',
      min: -60,
      max: 60,
      step: 1,
      unit: '%',
      hint: 'Moves the centre up or down.',
      vary: 0.12,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 5,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Heaviest line, as a share of the gap.',
      vary: 0.1,
      live: true,
    },
  ],
  draw(input) {
    const { passage, box, form, inks, ink: inkOf, dial, reading, unit } = input;
    const get = reader(input.params);
    const cx = box.x + box.width * (0.5 + get('x') / 100);
    const cy = box.y + box.height * (0.5 + get('y') / 100);
    const outer = (Math.min(box.width, box.height) / 2) * (get('size') / 100);
    const inner = outer * (get('hole') / 100);
    const relief = (time: number) => dial('relief', time) / 100;
    const weight = (time: number) => dial('weight', time) / 100;
    const start = -Math.PI / 2 + (get('turn') / 180) * Math.PI;
    const density = get('turns');
    const shapes = perInk(() => new Shapes());

    if (form === 'groove') {
      const turns = density;
      const gap = (outer - inner) / turns;
      const perTurn = 240;
      const count = Math.round(turns * perTurn);
      const voices = inks.by === 'pitch' && inks.steps > 1 ? 3 : 1;
      const grid = passage.grid(Math.min(4096, count), voices === 3 ? 3 : 24, reading, 0.0004);
      const loud = passage.whole.loudness(Math.min(4096, count), 0.0006);
      // From the quiet end of this passage to the loud end, so steady music still moves the line.
      const sorted = Float32Array.from(loud).sort();
      const quiet = sorted[Math.floor(sorted.length * 0.12)] as number;
      const full = sorted[Math.floor(sorted.length * 0.97)] as number;
      const span = Math.max(0.08, full - quiet);
      const read = (t: number) => {
        const at = t * (loud.length - 1);
        const i = Math.floor(at);
        const level = lerp(
          loud[i] as number,
          loud[Math.min(loud.length - 1, i + 1)] as number,
          at - i,
        );
        return clamp((level - quiet) / span) * passage.heard(t);
      };
      const centroid = passage.track(passage.map.centroid, 1024, 0.002);
      const piece = perTurn / 8;
      for (let voice = 0; voice < voices; voice++) {
        for (let from = 0; from < count; from += piece) {
          const xy: number[] = [];
          const widths: number[] = [];
          // Pieces overlap by a step, so no seam shows between them.
          const to = Math.min(count, from + piece + 1);
          let level = 0;
          for (let i = from; i <= to; i++) {
            const t = Math.min(1, i / count);
            const value =
              voices === 3 ? grid.at(t, (voice + 0.5) / 3) : read(t) ** reading.contrast;
            level = Math.max(level, value);
            const tone = centroid[Math.min(1023, Math.floor(t * 1024))] as number;
            const lane = voices === 3 ? ((voice - 1) / 3) * gap : 0;
            const push = relief(t) * gap * 2.4 * value * Math.sin(t * TAU * turns * 0.5 + tone * 9);
            const r = outer - gap / 2 - (outer - inner - gap) * t + lane + push;
            const angle = start + (i / perTurn) * TAU;
            xy.push(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
            const most = (gap / voices) * weight(t);
            widths.push(Math.max(0.35 * unit, most * (0.05 + 0.95 * value)));
          }
          const time = from / count;
          const ink = inkOf({ time, pitch: voices === 3 ? (voice + 0.5) / 3 : 0, level });
          shapes.of(ink).ribbon(time, xy, widths);
        }
      }
      return shapes.layers();
    }

    const sweep = (get('sweep') / 360) * TAU;
    const full = get('sweep') >= 359.5;

    if (form === 'needles') {
      const spokes = Math.round(density * 4);
      const steps = 72;
      const grid = passage.grid(spokes, 48, reading, 0, 0.012);
      for (let i = 0; i < spokes; i++) {
        const t = (i + 0.5) / spokes;
        const angle = start + sweep * (full ? t : t - 0.5);
        const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
        let xy: number[] = [];
        let widths: number[] = [];
        let current: InkIndex = 0;
        const flush = () => {
          if (xy.length >= 4) shapes.of(current).ribbon(t, xy, widths);
          xy = [];
          widths = [];
        };
        for (let s = 0; s <= steps; s++) {
          const v = s / steps;
          const level = grid.at(t, v);
          const r = lerp(inner, outer, v) + relief(t) * level * (outer - inner) * 0.12;
          const ink = inkOf({ time: t, pitch: v, level });
          const width = ((sweep * r) / spokes) * weight(t) * level;
          const visible = width > 0.25 * unit;
          if (!visible || ink !== current) {
            if (visible && xy.length) {
              xy.push(cx + r * dx, cy + r * dy);
              widths.push(width);
            }
            flush();
            current = ink;
          }
          if (visible) {
            xy.push(cx + r * dx, cy + r * dy);
            widths.push(width);
          }
        }
        flush();
      }
      return shapes.layers();
    }

    const rings = Math.round(density);
    const samples = 900;
    const grid = passage.grid(samples, Math.min(96, rings), reading, 0.003, 0);
    const horizon = new Horizon(samples + 1);
    const lines = perInk(() => new Lines());
    const gap = (outer - inner) / rings;
    const angleAt = (sample: number) =>
      start + sweep * (full ? sample / samples : sample / samples - 0.5);
    const block = samples / 60;
    for (let ring = 0; ring < rings; ring++) {
      const v = rings > 1 ? ring / (rings - 1) : 0;
      const base = inner + (ring + 0.5) * gap;
      const radii = new Float64Array(samples + 1);
      const levels = new Float32Array(samples + 1);
      for (let s = 0; s <= samples; s++) {
        const u = s / samples;
        // A closed circle has to meet itself, so its ends fade into each other.
        const seam = full ? ease(u / 0.015) * ease((1 - u) / 0.015) : 1;
        const level = grid.at(u, v) * seam;
        levels[s] = level;
        radii[s] = base + relief(u) * level * (outer - inner) * 0.42;
      }
      horizon.add(radii, (run) => {
        let ink: InkIndex | null = null;
        let piece = -1;
        let collector: Lines | null = null;
        for (let i = 0; i < run.length; i += 2) {
          const sample = run[i] as number;
          const r = run[i + 1] as number;
          const angle = angleAt(sample);
          const [x, y] = [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
          const level = levels[Math.round(sample)] as number;
          const t = sample / samples;
          const next = inkOf({ time: t, pitch: v, level });
          const nextPiece = Math.floor(sample / block);
          if (next !== ink || nextPiece !== piece) {
            collector?.to(x, y);
            ink = next;
            piece = nextPiece;
            const width = Math.max(0.4 * unit, gap * weight(t) * (0.16 + 0.6 * level));
            collector = lines.of(ink).begin(width, t);
          }
          collector?.to(x, y);
        }
      });
    }
    return lines.layers();
  },
};
