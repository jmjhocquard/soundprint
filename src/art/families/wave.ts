import { between } from '../features.ts';
import { Lines, perInk, Shapes } from '../geometry.ts';
import { loudParts, threeRegisters } from '../levels.ts';
import { smooth } from '../passage.ts';
import { clamp, type Family, lerp, reader } from '../types.ts';

const TAU = Math.PI * 2;

/** The waveform as a bold figure. Time runs along the longer side. */
export const wave: Family = {
  id: 'wave',
  name: 'Wave',
  hint: 'The loudness of the sound from start to end, as one bold figure.',
  forms: [
    {
      id: 'column',
      name: 'Column',
      hint: 'A turned column of slabs. Each is a moment, as wide as it is loud, lows at its core.',
      marks: ['mark.across', 'mark.down', 'mark.opacity'],
      start: {
        params: { blocks: 34, reach: 100, gap: 16, taper: 0, sides: 60 },
        reading: { floor: 0.05, contrast: 1.5 },
      },
    },
    {
      id: 'comb',
      name: 'Comb',
      hint: 'Left grows from one edge, right from the other. Where both are loud their teeth mesh.',
      marks: ['mark.across', 'mark.down', 'mark.density', 'mark.opacity'],
      start: {
        params: { blocks: 72, reach: 92, gap: 0, taper: 0, sides: 70 },
        reading: { floor: 0, contrast: 1.2 },
      },
    },
    {
      id: 'pen',
      name: 'Pen',
      hint: 'One unbroken line, written like a drill. Loud sound loops high, bright sound loops tight.',
      marks: ['mark.weight', 'mark.opacity'],
      start: {
        params: { rows: 9, loops: 4.6, reach: 78, lean: 30, weight: 1.9 },
        reading: { floor: 0.05, contrast: 1.4 },
      },
    },
  ],
  params: [
    {
      id: 'blocks',
      label: 'Blocks',
      min: 8,
      max: 240,
      step: 1,
      hint: 'How many moments the sound is cut into.',
      forms: ['column', 'comb'],
    },
    {
      id: 'rows',
      label: 'Rows',
      min: 3,
      max: 40,
      step: 1,
      hint: 'How often the line turns back.',
      forms: ['pen'],
    },
    {
      id: 'loops',
      label: 'Loops',
      min: 0.5,
      max: 12,
      step: 0.1,
      hint: 'Loops in a stretch as long as a row is high.',
      forms: ['pen'],
    },
    {
      id: 'reach',
      label: 'Reach',
      min: 5,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far the loudest moment goes.',
      vary: 0.12,
      live: true,
    },
    {
      id: 'gap',
      label: 'Paper',
      min: 0,
      max: 90,
      step: 1,
      unit: '%',
      hint: 'Paper left between the blocks.',
      forms: ['column', 'comb'],
      live: ['column', 'comb'],
    },
    {
      id: 'taper',
      label: 'Taper',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Slopes each block towards the next one.',
      forms: ['column', 'comb'],
      vary: 0.3,
    },
    {
      id: 'sides',
      label: 'Left and right',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much a sound on one side pulls the figure there.',
      forms: ['column', 'comb'],
      vary: 0.2,
    },
    {
      id: 'lean',
      label: 'Slant',
      min: -100,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Leans the loops, like handwriting.',
      forms: ['pen'],
      vary: 0.25,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 0.3,
      max: 8,
      step: 0.1,
      hint: 'Line weight.',
      vary: 0.05,
      forms: ['pen'],
      live: ['pen'],
    },
  ],
  draw(input) {
    const { passage, box, form, inks, ink: inkOf, dial, reading, unit } = input;
    const get = reader(input.params);
    const down = box.height > box.width;
    const length = down ? box.height : box.width;
    const across = down ? box.width : box.height;
    /** From along time and across it to the sheet. */
    const place = (out: number[], along: number, side: number) => {
      if (down) out.push(box.x + side, box.y + along);
      else out.push(box.x + along, box.y + side);
    };

    if (form === 'pen') {
      if (passage.silent) return [];
      // Rows of writing run across the sheet, as high in a tall frame as in a wide one.
      const reach = get('reach') / 100;
      const high = Math.sqrt(box.width * box.height) / get('rows');
      const rows = Math.max(2, Math.round(box.height / high - 0.6 * reach));
      const gap = box.height / (rows + 0.6 * reach);
      // The turns swing out as far as the loops on them are high.
      const near = Math.min(gap * (0.5 + 0.75 * reach), box.width * 0.4);
      const top = 0.3 * reach * gap;
      const straight = box.width - 2 * near;
      const pitch = gap / get('loops');
      // Softened, or a sudden attack would bend the pen into a corner.
      const loud = between(smooth(loudParts(passage, 700, reading), 700, 1, 1));
      const bright = between(passage.track(passage.map.centroid, 700, 0.004));
      // The line runs to and fro, with a half circle at each turn.
      const bend = (Math.PI * gap) / 2;
      const total = rows * straight + (rows - 1) * bend;
      /** Where the line would run in silence, and which way it heads. */
      const spine = (s: number): [number, number, number, number] => {
        const row = Math.min(rows - 1, Math.floor(s / (straight + bend)));
        const rest = s - row * (straight + bend);
        const way = row % 2 ? -1 : 1;
        const middle = top + (row + 0.5) * gap;
        if (rest <= straight) {
          return [way > 0 ? near + rest : near + straight - rest, middle, way, 0];
        }
        const turn = ((rest - straight) / bend) * Math.PI;
        const centre = way > 0 ? near + straight : near;
        return [
          centre + way * Math.sin(turn) * (gap / 2),
          middle + gap / 2 - Math.cos(turn) * (gap / 2),
          way * Math.cos(turn),
          Math.sin(turn),
        ];
      };
      const each = 18;
      const stride = pitch / each;
      const lean = get('lean') / 100;
      const edge = (Math.max(get('weight'), 0.3) * unit) / 2;
      const lines = perInk(() => new Lines());
      let phase = 0;
      let last: [number, number] | null = null;
      let meet: [number, number] | null = null;
      const steps = Math.ceil(total / stride - 1e-6);
      const piece = each * 2;
      for (let from = 0; from < steps; from += piece) {
        const time = from / steps;
        const level = loud(time);
        const line = lines
          .of(inkOf({ time, pitch: bright(time), level }))
          .begin(dial('weight', time) * unit, time);
        // Pieces end half way between two points, where a smooth line has no corner.
        if (meet) line.to(meet[0], meet[1]);
        for (let i = from; i < Math.min(steps, from + piece + 1); i++) {
          const t = i / steps;
          const [x, y, dx, dy] = spine((i + 0.5) * stride * (total / (steps * stride)));
          const turned = phase + (TAU / each) * lerp(0.55, 1.5, clamp(bright(t) * 1.3));
          const tall = gap * 0.8 * (dial('reach', t) / 100) * loud(t);
          const rise = tall * Math.cos(turned);
          const wide = Math.min(tall * 0.5, pitch * 2.2) * Math.sin(turned);
          const fall = dy * wide + dx * rise;
          const next: [number, number] = [
            box.x + clamp(x + dx * wide - dy * rise - lean * fall * 0.6, edge, box.width - edge),
            box.y + clamp(y + fall, edge, box.height - edge),
          ];
          if (last && i === from + piece) {
            meet = [(last[0] + next[0]) / 2, (last[1] + next[1]) / 2];
            line.to(meet[0], meet[1]);
            break;
          }
          line.to(next[0], next[1]);
          last = next;
          phase = turned;
        }
      }
      return lines.layers({ smooth: true });
    }

    const count = Math.round(get('blocks'));
    const shapes = perInk(() => new Shapes());
    // Blocks that touch overlap a little, or a hair of paper shows between them.
    const hair = 0.3 * unit;
    const step = (length - hair) / count;
    const taper = get('taper') / 100;
    const sides = get('sides') / 100;
    const loud = loudParts(passage, count, reading);
    const balance = passage.track(passage.map.balance, count);
    const quad = (
      time: number,
      ink: number,
      along: number,
      thick: number,
      a: [number, number],
      b: [number, number],
    ) => {
      const xy: number[] = [];
      place(xy, along, a[0]);
      place(xy, along, b[0]);
      place(xy, along + thick, b[1]);
      place(xy, along + thick, a[1]);
      shapes.of(ink).add(time, xy);
    };
    /** How far one side reaches, 0 to 1. -1 is left. */
    const side = (i: number, which: -1 | 1) => {
      const at = Math.min(count - 1, i);
      const lost = Math.max(0, -which * (balance[at] as number));
      const reach = dial('reach', (at + 0.5) / count) / 100;
      return (loud[at] as number) * reach * (1 - sides * Math.min(1, lost * 1.8));
    };

    if (form === 'comb') {
      const tone = passage.track(passage.map.centroid, count);
      for (let i = 0; i < count; i++) {
        const time = (i + 0.5) / count;
        const thick =
          (step / 2) * (1 - dial('gap', time) / 100) + (dial('gap', time) > 0 ? 0 : hair);
        for (const which of [-1, 1] as const) {
          const here = side(i, which) * across;
          if (here < 0.004 * across) continue;
          const next = lerp(here, side(i + 1, which) * across, taper);
          const along = hair / 2 + (i + (which < 0 ? 0.25 : 0.75)) * step - thick / 2;
          const ink = inkOf({ time, pitch: tone[i] as number, level: loud[i] as number });
          if (which < 0) quad(time, ink, along, thick, [0, 0], [here, next]);
          else quad(time, ink, along, thick, [across - here, across - next], [across, across]);
        }
      }
      return shapes.layers();
    }

    const registers = threeRegisters(passage, count, reading);
    const seam = Math.max(1.2 * unit, across * 0.008);
    for (let i = 0; i < count; i++) {
      const time = (i + 0.5) / count;
      const thick = step * (1 - dial('gap', time) / 100) + (dial('gap', time) > 0 ? 0 : hair);
      const along = hair / 2 + (i + 0.5) * step - thick / 2;
      const energies = registers.map((track) => (track[i] as number) + 0.02);
      const sum = energies.reduce((a, b) => a + b, 0);
      for (const which of [-1, 1] as const) {
        const here = (side(i, which) * across) / 2;
        const next = lerp(here, (side(i + 1, which) * across) / 2, taper);
        let from = 0;
        for (let r = 0; r < 3; r++) {
          const to = from + (energies[r] as number) / sum;
          const inner = r === 0 ? 0 : seam / 2;
          const outer = r === 2 ? 0 : seam / 2;
          const a = from * here + inner;
          const b = to * here - outer;
          if (b - a > 0.4 * unit) {
            const ends = (near: number, far: number): [number, number] => [
              across / 2 + which * near,
              across / 2 + which * Math.max(far, 0),
            ];
            quad(
              time,
              inkOf({ time, pitch: (r + 0.5) / 3, level: energies[r] as number }),
              along,
              thick,
              ends(a, from * next + inner),
              ends(b, Math.max(from * next + inner, to * next - outer)),
            );
          }
          from = to;
        }
      }
    }
    return inks.steps ? shapes.layers() : [];
  },
};
