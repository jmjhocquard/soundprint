import { perInk, Shapes } from '../geometry.ts';
import { clipToBox, sector } from '../polygon.ts';
import { type Family, reader } from '../types.ts';

const TAU = Math.PI * 2;

/** The spectrogram bent around a centre, in solid pieces. */
export const polar: Family = {
  id: 'polar',
  name: 'Burst',
  hint: 'Time goes round a centre, low notes outside and high notes inside, in solid pieces.',
  forms: [
    {
      id: 'burst',
      name: 'Burst',
      hint: 'Blocks that grow as they leave the centre, each as large as its note is loud.',
      marks: ['mark.size', 'mark.turn', 'mark.density', 'mark.opacity'],
      start: {
        params: {
          moments: 72,
          rings: 20,
          size: 100,
          hole: 5,
          turn: 90,
          x: -18,
          y: 22,
          fill: 94,
          length: 94,
        },
        reading: { floor: 0.28, contrast: 1.1 },
      },
    },
    {
      id: 'arcs',
      name: 'Arcs',
      hint: 'Each ring is a register. An arc lasts as long as the register sounds.',
      marks: ['mark.opacity'],
      start: {
        params: {
          moments: 160,
          rings: 15,
          size: 130,
          hole: 16,
          turn: -90,
          x: -30,
          y: 12,
          fill: 72,
          length: 100,
        },
        reading: { floor: 0.36, contrast: 0.8 },
      },
    },
  ],
  params: [
    {
      id: 'moments',
      label: 'Moments',
      min: 24,
      max: 320,
      step: 1,
      hint: 'How many parts one turn has.',
    },
    { id: 'rings', label: 'Rings', min: 4, max: 48, step: 1, hint: 'How many registers.' },
    {
      id: 'size',
      label: 'Size',
      min: 40,
      max: 260,
      step: 1,
      unit: '%',
      hint: 'Large figures are cropped by the frame.',
      vary: 0.08,
    },
    {
      id: 'hole',
      label: 'Centre',
      min: 1,
      max: 70,
      step: 1,
      unit: '%',
      hint: 'Open space in the middle.',
    },
    {
      id: 'turn',
      label: 'Rotation',
      min: -180,
      max: 180,
      step: 1,
      unit: '°',
      hint: 'Where time starts.',
      vary: 0.4,
    },
    {
      id: 'x',
      label: 'Across',
      min: -60,
      max: 60,
      step: 1,
      unit: '%',
      hint: 'Moves the centre sideways.',
      vary: 0.12,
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
      id: 'fill',
      label: 'Thickness',
      min: 10,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much of its ring the loudest piece fills.',
      vary: 0.1,
      live: true,
    },
    {
      id: 'length',
      label: 'Length',
      min: 10,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much of its time each piece lasts.',
      vary: 0.1,
      live: true,
    },
  ],
  draw(input) {
    const { passage, box, form, ink: inkOf, dial, reading, unit } = input;
    const get = reader(input.params);
    const cx = box.x + box.width * (0.5 + get('x') / 100);
    const cy = box.y + box.height * (0.5 + get('y') / 100);
    const moments = Math.round(get('moments'));
    const rings = Math.round(get('rings'));
    const start = -Math.PI / 2 + (get('turn') / 180) * Math.PI;
    const grid = passage.grid(moments, rings, reading, 0, 0);
    const level = (moment: number, ring: number) =>
      grid.values[(rings - 1 - ring) * moments + moment] as number;
    const shapes = perInk(() => new Shapes());
    const least = 0.5 * unit;

    if (form === 'burst') {
      const far = Math.hypot(
        Math.max(cx - box.x, box.x + box.width - cx),
        Math.max(cy - box.y, box.y + box.height - cy),
      );
      const outer = far * (get('size') / 100);
      const inner = outer * (get('hole') / 100);
      const growth = Math.log(outer / inner) / rings;
      for (let ring = 0; ring < rings; ring++) {
        const middle = inner * Math.exp((ring + 0.5) * growth);
        for (let m = 0; m < moments; m++) {
          const value = level(m, ring);
          const time = (m + 0.5) / moments;
          const half = (Math.sqrt(value) * dial('fill', time)) / 200;
          if (half * middle * growth * 2 < least) continue;
          const angle = start + time * TAU;
          const swing = ((Math.sqrt(value) * dial('length', time)) / 200) * (TAU / moments);
          const outline = clipToBox(
            sector(
              cx,
              cy,
              middle * Math.exp(-half * growth),
              middle * Math.exp(half * growth),
              angle - swing,
              angle + swing,
              0.12 * unit,
            ),
            box,
          );
          const pitch = 1 - (ring + 0.5) / rings;
          shapes.of(inkOf({ time, pitch, level: value })).add(time, outline);
        }
      }
      return shapes.layers();
    }

    // By the area of the frame, so that a long one is crossed and not just dotted.
    const outer = (Math.sqrt(box.width * box.height) / 2) * (get('size') / 100);
    const inner = outer * (get('hole') / 100);
    const gap = (outer - inner) / rings;
    for (let ring = 0; ring < rings; ring++) {
      const middle = inner + (ring + 0.5) * gap;
      const pitch = 1 - (ring + 0.5) / rings;
      let from = 0;
      while (from < moments) {
        let to = from;
        let sum = 0;
        while (to < moments && level(to, ring) > 0) sum += level(to++, ring);
        if (to === from) {
          from++;
          continue;
        }
        const mean = sum / (to - from);
        const length = (to - from) * (dial('length', (from + 0.5) / moments) / 100);
        // Long arcs are cut in pieces, so playback can follow them. They overlap by a hair.
        const pieces = Math.max(1, Math.round((length / moments) * 24));
        const hair = (0.3 * unit) / middle / TAU;
        for (let p = 0; p < pieces; p++) {
          const a = (from + (length * p) / pieces) / moments;
          const b = (from + (length * (p + 1)) / pieces) / moments;
          const time = (a + b) / 2;
          const half = (gap / 2) * (dial('fill', time) / 100) * (0.12 + 0.88 * mean);
          if (half < 0.2 * unit) continue;
          const outline = clipToBox(
            sector(
              cx,
              cy,
              middle - half,
              middle + half,
              start + a * TAU,
              start + (p + 1 < pieces ? b + hair : b) * TAU,
              0.12 * unit,
            ),
            box,
          );
          shapes.of(inkOf({ time, pitch, level: mean })).add(time, outline);
        }
        from = to;
      }
    }
    return shapes.layers();
  },
};
