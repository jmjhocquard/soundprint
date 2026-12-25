import { type InkIndex, Lines, perInk, Shapes } from '../geometry.ts';
import { Horizon } from '../horizon.ts';
import { clamp, ease, type Family, reader } from '../types.ts';

const SAMPLES = 420;

/** Stacked profiles with everything behind a ridge removed. */
export const strata: Family = {
  id: 'strata',
  name: 'Strata',
  hint: 'Stacked profiles of the sound, each hiding what is behind it.',
  forms: [
    {
      id: 'moments',
      name: 'Moments',
      hint: 'Each line is one moment, bass to treble.',
      marks: ['mark.weight', 'mark.across', 'mark.density', 'mark.opacity'],
    },
    {
      id: 'registers',
      name: 'Registers',
      hint: 'Each line is one register, start to end.',
      marks: ['mark.weight', 'mark.opacity'],
    },
    {
      id: 'cutouts',
      name: 'Cutouts',
      hint: 'Solid layers, like cut paper.',
      moves: 'levels',
      marks: ['mark.opacity'],
    },
  ],
  params: [
    { id: 'rows', label: 'Layers', min: 5, max: 160, step: 1, hint: 'Lines on the sheet.' },
    {
      id: 'relief',
      label: 'Relief',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Height of the ridges.',
      vary: 0.22,
      live: true,
    },
    {
      id: 'lean',
      label: 'Lean',
      min: -100,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Slides each layer sideways.',
      vary: 0.3,
    },
    {
      id: 'soften',
      label: 'Smoothing',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Rounds the profiles.',
      vary: 0.2,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 0.3,
      max: 8,
      step: 0.1,
      hint: 'Line weight.',
      vary: 0.05,
      forms: ['moments', 'registers'],
      live: ['moments', 'registers'],
    },
    {
      id: 'hatch',
      label: 'Hatching',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Vertical shading under the ridges.',
      forms: ['moments', 'registers'],
    },
    {
      id: 'mirror',
      label: 'Mirror',
      min: 0,
      max: 1,
      step: 1,
      hint: 'Folds each layer about the middle.',
      vary: 0,
    },
  ],
  draw(input) {
    const { passage, box, form, inks, ink: inkOf, dial, reading, unit } = input;
    const get = reader(input.params);
    const rows = Math.round(get('rows'));
    const relief = get('relief') / 100;
    const lean = get('lean') / 100;
    const soften = get('soften') / 100;
    const mirror = get('mirror') >= 0.5;
    const byMoment = form === 'moments';

    // `level` reads the sound for a layer (0 back, 1 front) at a place along it.
    const grid = byMoment
      ? passage.grid(rows, 96, reading, 0, 0.004 + soften * 0.05)
      : passage.grid(SAMPLES, Math.min(96, rows), reading, 0.0012 + soften * 0.03, 0);
    const level = (depth: number, along: number) =>
      byMoment ? grid.at(depth, along) : grid.at(along, 1 - depth);

    const most = form === 'cutouts' ? 0.55 : 0.4;
    const height = relief * box.height * most;
    // The back layer needs room to rise, the front one sits near the edge.
    const top = box.y + height * 0.72;
    const spacing = (box.y + box.height - top) / (rows - (form === 'cutouts' ? 0 : 0.6));
    const horizon = new Horizon(SAMPLES);
    const lines = perInk(() => new Lines());
    const hatches = perInk(() => new Lines());
    const shapes = perInk(() => new Shapes());
    const px = (sample: number) => box.x + (sample / (SAMPLES - 1)) * box.width;
    const floorY = box.y + box.height;

    for (let row = rows - 1; row >= 0; row--) {
      const depth = rows > 1 ? row / (rows - 1) : 0;
      const base = top + (row + (form === 'cutouts' ? 0.3 : 0.4)) * spacing;
      const shift = lean * (depth - 0.5) * 0.7;
      // Front layers of cut paper rise less, or the nearest one would hide the rest.
      const rise = form === 'cutouts' ? 1 - 0.62 * depth : 1;
      const levels = new Float32Array(SAMPLES);
      const heights = new Float64Array(SAMPLES);
      const along = (sample: number) => {
        const u = sample / (SAMPLES - 1) - shift;
        return mirror ? Math.abs(2 * u - 1) : u;
      };
      let loudest = 0;
      for (let s = 0; s < SAMPLES; s++) {
        const u = along(s);
        // Ridges settle to the ground at both ends instead of being cut off.
        const edge = mirror ? ease((1 - u) / 0.12) : ease(u / 0.07) * ease((1 - u) / 0.07);
        const value = u >= 0 && u <= 1 ? level(depth, u) * edge : 0;
        levels[s] = value;
        loudest = Math.max(loudest, value);
        const lift = (dial('relief', byMoment ? depth : clamp(u)) / 100) * box.height * most;
        heights[s] = -(base - value * lift * rise);
      }
      const time = byMoment ? depth : 0;
      const pitchOf = (s: number) => (byMoment ? along(s) : 1 - depth);
      const inkAt = (s: number): InkIndex =>
        inkOf({
          time: byMoment ? depth : clamp(along(s)),
          pitch: pitchOf(s),
          level: byMoment ? loudest : (levels[s] as number),
        });

      if (form === 'cutouts') {
        const ink =
          inks.by === 'pitch' || inks.ramp
            ? inkOf({ time: depth, pitch: 1 - depth, level: loudest })
            : inks.turn(row);
        const covered = Array.from({ length: SAMPLES }, (_, s) => Math.max(horizon.at(s), -floorY));
        horizon.add(heights, (run) => {
          // One ink alone alternates with bare paper, or the layers would merge.
          if (inks.steps === 1 && row % 2 === 1) return;
          const outline: number[] = [];
          for (let i = 0; i < run.length; i += 2)
            outline.push(px(run[i] as number), -(run[i + 1] as number));
          const first = run[0] as number;
          const last = run.at(-2) as number;
          // Back along the edge of the layer in front, and a hair under it, so no paper shows through.
          const under = (at: number) => {
            const s = Math.min(SAMPLES - 2, Math.floor(at));
            const [a, b] = [covered[s] as number, covered[s + 1] as number];
            outline.push(px(at), -(a + (b - a) * (at - s)) + 0.8 * unit);
          };
          under(last);
          for (let s = Math.ceil(last) - 1; s > first; s--) under(s);
          under(first);
          shapes.of(ink).add(depth, outline);
        });
        continue;
      }

      const hatch = get('hatch') / 100;
      if (hatch > 0) {
        const every = Math.max(2, Math.round(9 - hatch * 6));
        for (let s = (row * 2) % every; s < SAMPLES; s += every) {
          const from = heights[s] as number;
          const to = Math.max(horizon.at(s), -base);
          const reach = (levels[s] as number) * hatch;
          if (from <= to || reach < 0.03) continue;
          const end = from - (from - to) * Math.min(1, reach * 1.6);
          const x = px(s);
          const collector = hatches
            .of(inkAt(s))
            .begin(
              dial('weight', byMoment ? depth : clamp(along(s))) * unit * 0.42,
              byMoment ? time : clamp(along(s)),
            );
          collector.to(x, -from);
          collector.to(x, -end);
        }
      }
      horizon.add(heights, (run) => {
        let ink: InkIndex | null = null;
        let block = -1;
        let collector: Lines | null = null;
        for (let i = 0; i < run.length; i += 2) {
          const sample = run[i] as number;
          const x = px(sample);
          const y = -(run[i + 1] as number);
          const near = Math.round(sample);
          const next = inkAt(near);
          // Lines that run through time are cut in pieces, so playback can follow them.
          const nextBlock = byMoment ? 0 : Math.floor(sample / 14);
          if (next !== ink || nextBlock !== block) {
            collector?.to(x, y);
            ink = next;
            block = nextBlock;
            const emphasis = byMoment ? 0.7 + 0.6 * loudest : 0.7 + 0.6 * (levels[near] as number);
            const at = byMoment ? time : clamp(along(sample));
            collector = lines.of(ink).begin(dial('weight', at) * unit * emphasis, at);
          }
          collector?.to(x, y);
        }
      });
    }
    if (form === 'cutouts') return shapes.layers();
    return [...hatches.layers(), ...lines.layers()];
  },
};
