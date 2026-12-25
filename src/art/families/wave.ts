import { between } from '../features.ts';
import { perInk, Shapes } from '../geometry.ts';
import { loudParts, threeRegisters } from '../levels.ts';
import { smooth } from '../passage.ts';
import { clamp, ease, type Family, lerp, reader } from '../types.ts';

const TAU = Math.PI * 2;

/** The waveform as a bold figure. */
export const wave: Family = {
  id: 'wave',
  name: 'Wave',
  hint: 'The loudness of the sound from start to end, as one bold figure.',
  forms: [
    {
      id: 'column',
      name: 'Column',
      hint: 'A turned column of slabs. Each is a moment, as wide as it is loud, lows at its core.',
      moves: 'levels',
      marks: ['mark.across', 'mark.down', 'mark.opacity'],
      start: {
        params: { blocks: 34, reach: 100, gap: 16, sides: 60 },
        reading: { floor: 0.05, contrast: 1.5 },
      },
    },
    {
      id: 'comb',
      name: 'Comb',
      hint: 'Left and right close in from the edges. The paper between them opens where it is quiet.',
      moves: 'levels',
      marks: ['mark.across', 'mark.down', 'mark.density', 'mark.opacity'],
      start: {
        params: { blocks: 52, reach: 100, gap: 26, teeth: 60, sides: 70 },
        reading: { floor: 0, contrast: 1.2 },
      },
    },
    {
      id: 'pen',
      name: 'Pen',
      hint: 'One unbroken line, written like a drill. Loud sound loops high, bright sound loops tight.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { rows: 4, loops: 3.2, reach: 100, lean: 30, weight: 20 },
        reading: { floor: 0.05, contrast: 0.8 },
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
      max: 12,
      step: 1,
      hint: 'How often the line turns back.',
      forms: ['pen'],
    },
    {
      id: 'loops',
      label: 'Loops',
      min: 1,
      max: 8,
      step: 0.1,
      hint: 'Loops in a stretch as long as a row is high.',
      forms: ['pen'],
    },
    {
      id: 'reach',
      label: 'Reach',
      min: 25,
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
      max: 80,
      step: 1,
      unit: '%',
      hint: 'Paper left between the blocks.',
      forms: ['column', 'comb'],
      live: ['column', 'comb'],
    },
    {
      id: 'teeth',
      label: 'Teeth',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How deep the two sides bite into each other where the sound changes fast.',
      forms: ['comb'],
      vary: 0.2,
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
      min: 3,
      max: 40,
      step: 0.5,
      hint: 'The broadest stroke of the nib.',
      vary: 0.05,
      forms: ['pen'],
      live: ['pen'],
    },
  ],
  draw(input) {
    const { passage, box, form, inks, ink: inkOf, dial, reading, unit } = input;
    const get = reader(input.params);
    // The comb always hangs from the left and right edges, because that is where its sound was.
    const down = form === 'comb' || box.height > box.width;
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
      const rows = Math.max(1, Math.round(box.height / high));
      const most = Math.min(get('weight') * unit, high / 4);
      // The first and last loops swing half their height out of their row.
      const gap = (box.height - most) / (rows - 1 + reach);
      const top = most / 2 + (reach * gap) / 2;
      const near = Math.min(gap / 2 + most / 2, box.width * 0.4);
      const straight = box.width - 2 * near;
      const pitch = gap / get('loops');
      // Softened to about half a loop, or a sudden attack would bend the pen into a corner.
      const loud = between(smooth(loudParts(passage, 700, reading), 700, 1, 4));
      const bright = between(passage.track(passage.map.centroid, 700, 0.004));
      // The line runs to and fro, with a half circle at each turn.
      const bend = (Math.PI * gap) / 2;
      const total = rows * straight + (rows - 1) * bend;
      /** Where the line would run in silence, which way it heads, and how freely it loops there. */
      const spine = (s: number): [number, number, number, number, number] => {
        const row = Math.min(rows - 1, Math.floor(s / (straight + bend)));
        const rest = s - row * (straight + bend);
        const way = row % 2 ? -1 : 1;
        const middle = top + row * gap;
        if (rest <= straight) {
          // Loops calm down before a turn, where they would run into each other.
          const room = Math.min(
            row > 0 ? rest : Infinity,
            row < rows - 1 ? straight - rest : Infinity,
          );
          const free = ease(room / (pitch * 0.9));
          return [way > 0 ? near + rest : near + straight - rest, middle, way, 0, free];
        }
        const turn = ((rest - straight) / bend) * Math.PI;
        const centre = way > 0 ? near + straight : near;
        return [
          centre + way * Math.sin(turn) * (gap / 2),
          middle + gap / 2 - Math.cos(turn) * (gap / 2),
          way * Math.cos(turn),
          Math.sin(turn),
          0,
        ];
      };
      const each = Math.round(clamp(9000 / (total / pitch), 14, 44));
      const steps = Math.ceil(total / (pitch / each) - 1e-6);
      const lean = get('lean') / 100;
      const xy = new Float64Array((steps + 1) * 2);
      let phase = 0;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const [x, y, dx, dy, free] = spine(t * total);
        phase += (TAU / each) * lerp(0.6, 1.45, clamp(bright(t) * 1.3));
        const tall = gap * 0.5 * (dial('reach', t) / 100) * loud(t) * free;
        const rise = tall * Math.cos(phase);
        const wide = Math.min(tall * 0.62, pitch * 1.6) * Math.sin(phase);
        const fall = dy * wide + dx * rise;
        xy[i * 2] =
          box.x + clamp(x + dx * wide - dy * rise - lean * fall, most / 2, box.width - most / 2);
        xy[i * 2 + 1] = box.y + clamp(y + fall, most / 2, box.height - most / 2);
      }
      // A broad nib held at a fixed angle: strokes along it are thin, strokes across it full.
      const nib = -0.7;
      const widths = new Float64Array(steps + 1);
      for (let i = 0; i <= steps; i++) {
        const [a, b] = [Math.max(0, i - 1) * 2, Math.min(steps, i + 1) * 2];
        const angle = Math.atan2(
          (xy[b + 1] as number) - (xy[a + 1] as number),
          (xy[b] as number) - (xy[a] as number),
        );
        const full = Math.min(most, dial('weight', i / steps) * unit);
        widths[i] = Math.max(
          0.3 * unit,
          full * (0.16 + 0.84 * Math.abs(Math.sin(angle - nib)) ** 1.4),
        );
      }
      const strokes = perInk(() => new Shapes());
      const piece = Math.max(6, Math.round(each / 2));
      for (let from = 0; from < steps; from += piece) {
        const time = Math.min(1, (from + piece / 2) / steps);
        const ink = inkOf({ time, pitch: bright(time), level: loud(time) });
        // Pieces share a step, or a hair of paper shows between them.
        strokes.of(ink).ribbon(time, xy, widths, from, Math.min(steps, from + piece + 1));
      }
      return strokes.layers();
    }

    const count = Math.round(get('blocks'));
    const shapes = perInk(() => new Shapes());
    // Blocks that touch overlap a little, or a hair of paper shows between them.
    const hair = 0.3 * unit;
    const step = (length - hair) / count;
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
      // Two solid sides and the paper between them. The paper is the figure.
      const tone = passage.track(passage.map.centroid, count);
      const change = passage.track(passage.map.flux, count);
      const sharp = Float32Array.from(change).sort()[Math.floor(count * 0.95)] || 1;
      const seam = Math.max(2.4 * unit, across * 0.012);
      for (let i = 0; i < count; i++) {
        const time = (i + 0.5) / count;
        const thick = step * (1 - dial('gap', time) / 100) + (dial('gap', time) > 0 ? 0 : hair);
        const along = hair / 2 + (i + 0.5) * step - thick / 2;
        const level = loud[i] as number;
        const reach = level * Math.min(1, dial('reach', time) / 100);
        const open = Math.max(seam, across * (1 - reach));
        const bite = (get('teeth') / 100) * Math.min(1, (change[i] as number) / sharp) * level;
        const side = clamp((balance[i] as number) * 1.6, -1, 1) * sides;
        const middle =
          across * (0.5 + 0.3 * side * reach) + (i % 2 ? -1 : 1) * bite * across * 0.22;
        const ink = inkOf({ time, pitch: tone[i] as number, level });
        const left = middle - open / 2;
        const right = middle + open / 2;
        // Anything shorter looks like a chip at the edge and not like a bar.
        const least = 0.035 * across;
        if (left > least) quad(time, ink, along, thick, [0, 0], [left, left]);
        if (across - right > least) quad(time, ink, along, thick, [right, right], [across, across]);
      }
      return shapes.layers();
    }

    const registers = threeRegisters(passage.whole, count, reading);
    const seam = Math.max(1.2 * unit, across * 0.008);
    for (let i = 0; i < count; i++) {
      const time = (i + 0.5) / count;
      const thick = step * (1 - dial('gap', time) / 100) + (dial('gap', time) > 0 ? 0 : hair);
      const along = hair / 2 + (i + 0.5) * step - thick / 2;
      const energies = registers.map((track) => (track[i] as number) + 0.02);
      const sum = energies.reduce((a, b) => a + b, 0);
      for (const which of [-1, 1] as const) {
        const here = (side(i, which) * across) / 2;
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
              ends(a, a),
              ends(b, b),
            );
          }
          from = to;
        }
      }
    }
    return inks.steps ? shapes.layers() : [];
  },
};
