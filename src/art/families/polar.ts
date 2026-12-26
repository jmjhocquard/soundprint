import { BANDS } from '../../audio/soundmap.ts';
import { perInk, Shapes } from '../geometry.ts';
import type { Passage, Reading } from '../passage.ts';
import { clipToBox, sector } from '../polygon.ts';
import { type Family, lerp, reader } from '../types.ts';

const TAU = Math.PI * 2;

/** The spectrogram bent around a centre, in solid pieces. */
export const polar: Family = {
  id: 'polar',
  name: 'Burst',
  hint: 'Time turns, with the registers side by side, in solid pieces.',
  forms: [
    {
      id: 'burst',
      name: 'Burst',
      hint: 'Time goes round a centre, high notes inside. Blocks grow as they leave it, each as large as its note is loud.',
      marks: ['mark.size', 'mark.turn', 'mark.density', 'mark.opacity'],
      start: {
        params: {
          moments: 72,
          rings: 20,
          size: 84,
          hole: 5,
          turn: 90,
          x: -18,
          y: 22,
          fill: 94,
        },
        reading: { floor: 0.28, contrast: 1.1 },
      },
    },
    {
      id: 'bends',
      name: 'Bends',
      hint: 'The registers run side by side like tracks and turn back at the edge of the sheet. Each is as broad as it is loud.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { moments: 120, rings: 9, bends: 2, hole: 12, fill: 88 },
        reading: { floor: 0.3, contrast: 0.9 },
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
      hint: 'How many parts the time has.',
    },
    { id: 'rings', label: 'Rings', min: 4, max: 24, step: 1, hint: 'How many registers.' },
    {
      id: 'size',
      label: 'Size',
      min: 40,
      max: 260,
      step: 1,
      unit: '%',
      hint: 'Large figures are cropped by the frame.',
      vary: 0.08,
      forms: ['burst'],
    },
    {
      id: 'hole',
      label: 'Centre',
      min: 1,
      max: 45,
      step: 1,
      unit: '%',
      hint: 'Open space inside the turn.',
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
      forms: ['burst'],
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
      forms: ['burst'],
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
      forms: ['burst'],
    },
    {
      id: 'fill',
      label: 'Thickness',
      min: 30,
      max: 95,
      step: 1,
      unit: '%',
      hint: 'How much of its ring the loudest piece fills.',
      vary: 0.1,
      live: true,
    },
    {
      id: 'bends',
      label: 'Bends',
      min: 1,
      max: 6,
      step: 1,
      hint: 'How often the tracks turn back.',
      vary: 0.2,
      forms: ['bends'],
    },
  ],
  draw(input) {
    const { passage, box, form, ink: inkOf, dial, reading, unit } = input;
    const get = reader(input.params);
    const moments = Math.round(get('moments'));
    const rings = Math.round(get('rings'));
    const { level, pitch: pitchOf } =
      form === 'burst'
        ? heard(passage, moments, rings, reading, 0.4, 0)
        : heard(passage, moments, rings, reading, 0.5, 0.8 / moments);
    const shapes = perInk(() => new Shapes());
    const least = 0.5 * unit;

    if (form === 'burst') {
      const cx = box.x + box.width * (0.5 + get('x') / 100);
      const cy = box.y + box.height * (0.5 + get('y') / 100);
      const start = -Math.PI / 2 + (get('turn') / 180) * Math.PI;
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
          const swing = Math.sqrt(value) * 0.47 * (TAU / moments);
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
          shapes.of(inkOf({ time, pitch: pitchOf(ring), level: value })).add(time, outline);
        }
      }
      return shapes.layers();
    }

    // The tracks run along the longer side, so that a turn is as large as the frame allows.
    const down = box.height >= box.width;
    const long = down ? box.height : box.width;
    const bends = Math.round(get('bends'));
    const pitch = (down ? box.width : box.height) / (bends + 1);
    const core = (pitch / 2) * (get('hole') / 100);
    const lane = (pitch - 2 * core) / rings;
    // The outermost track touches the edge in its turn.
    const deep = pitch - core;
    const straight = long - 2 * deep;
    const bend = (Math.PI * pitch) / 2;
    // The first and last legs run on to the edge.
    const total = (bends + 1) * straight + bends * bend + 2 * deep;
    /** Where the middle of the tracks is after a length, and the way across them. */
    const at = (s: number, off: number): [number, number] => {
      const from = s - deep;
      const leg = Math.max(0, Math.min(bends, Math.floor(from / (straight + bend))));
      const rest = from - leg * (straight + bend);
      const centre = (leg + 0.5) * pitch;
      const up = leg % 2 === 0;
      const side = up ? -off : off;
      if (rest <= straight || leg === bends) {
        const along = deep + rest;
        return [centre + side, up ? long - along : along];
      }
      const turn = ((rest - straight) / bend) * Math.PI;
      const radius = pitch / 2 + (up ? off : -off);
      const end = up ? deep : long - deep;
      const swing = Math.sin(turn) * radius;
      return [centre + pitch / 2 - Math.cos(turn) * radius, up ? end - swing : end + swing];
    };
    const put = (out: number[], s: number, off: number) => {
      const [side, along] = at(s, off);
      if (down) out.push(box.x + side, box.y + along);
      else out.push(box.x + long - along, box.y + side);
    };
    // Loud, middling and soft, so that each stretch keeps one breadth and ends square.
    const breadth = (value: number) => (value <= 0 ? 0 : value < 0.3 ? 1 : value < 0.62 ? 2 : 3);
    const step = total / moments;
    // Where straight and round meet there must be a corner, whatever the pieces are.
    const joints: number[] = [];
    for (let leg = 0; leg < bends; leg++) {
      const start = deep + leg * (straight + bend);
      joints.push(start + straight, start + straight + bend);
    }
    const inTurn = (s: number) =>
      joints.some((joint, i) => i % 2 === 0 && s >= joint && s < (joints[i + 1] as number));
    const hair = 0.3 * unit;
    for (let ring = 0; ring < rings; ring++) {
      const off = pitch / 2 - core - (ring + 0.5) * lane;
      const fine = Math.acos(1 - Math.min(0.5, (0.12 * unit) / pitch)) * pitch;
      for (let from = 0; from < moments; ) {
        const own = breadth(level(from, ring));
        let to = from + 1;
        while (to < moments && breadth(level(to, ring)) === own) to++;
        const half = (lane / 2) * (dial('fill', (from + 0.5) / moments) / 100) * (own / 3);
        const stops = [from * step, to * step];
        // Long stretches are cut in pieces, so playback can follow them.
        const pieces = Math.max(1, Math.round(((to - from) / moments) * 40));
        for (let p = 1; p < pieces; p++) stops.push(lerp(from * step, to * step, p / pieces));
        if (own > 0 && half > 0.2 * unit) {
          stops.sort((a, b) => a - b);
          for (let p = 0; p + 1 < stops.length; p++) {
            const a = stops[p] as number;
            const b = Math.min(total, (stops[p + 1] as number) + (p + 2 < stops.length ? hair : 0));
            const cuts = [a, ...joints.filter((joint) => joint > a && joint < b), b];
            const one: number[] = [];
            const other: number[] = [];
            const add = (s: number) => {
              put(one, s, off - half);
              put(other, s, off + half);
            };
            for (let c = 0; c + 1 < cuts.length; c++) {
              const [u, v] = [cuts[c] as number, cuts[c + 1] as number];
              const steps = inTurn((u + v) / 2) ? Math.max(1, Math.ceil((v - u) / fine)) : 1;
              for (let i = c === 0 ? 0 : 1; i <= steps; i++) add(lerp(u, v, i / steps));
            }
            for (let i = other.length - 2; i >= 0; i -= 2) {
              one.push(other[i] as number, other[i + 1] as number);
            }
            const time = (a + b) / 2 / total;
            shapes
              .of(inkOf({ time, pitch: pitchOf(ring), level: level(from, ring) }))
              .add(time, clipToBox(one, box));
          }
        }
        from = to;
      }
    }
    return shapes.layers();
  },
};

interface Heard {
  /** 0 to 1. Ring 0 is the highest register. */
  level(moment: number, ring: number): number;
  /** The middle of a ring on the band scale, 0 low to 1 high. */
  pitch(ring: number): number;
}

/**
 * The spectrogram by moment and ring. The rings share out the registers that
 * sound, not the whole scale, or a flute would leave most of the sheet empty.
 * A sound that dies away has little above any fixed floor, so the floor comes
 * down until `share` of the sheet prints.
 */
function heard(
  passage: Passage,
  moments: number,
  rings: number,
  { floor, contrast, even = 0 }: Reading,
  share: number,
  blur: number,
): Heard {
  const fine = passage.whole.grid(moments, BANDS, { floor: 0, contrast: 1, even }, blur).values;
  const strong = Float32Array.from({ length: BANDS }, (_, band) =>
    fine
      .subarray(band * moments, (band + 1) * moments)
      .reduce((a, b) => a + Math.max(0, b - 0.12), 0),
  );
  const total = strong.reduce((a, b) => a + b, 0);
  let [low, high, below] = [0, BANDS, 0];
  for (let band = 0; band < BANDS; band++) {
    below += strong[band] as number;
    if (below < total * 0.015) low = band + 1;
    if (below < total * 0.985) high = band + 2;
  }
  high = Math.min(BANDS, high);
  // A single whistled note is not blown up into the whole sheet.
  const least = BANDS / 3;
  if (!(total > 0)) [low, high] = [0, BANDS];
  if (high - low < least) {
    low = Math.max(0, Math.min(BANDS - least, Math.round((low + high - least) / 2)));
    high = low + least;
  }
  const values = new Float32Array(moments * rings);
  for (let ring = 0; ring < rings; ring++) {
    const top = high - ((high - low) * ring) / rings;
    const bottom = high - ((high - low) * (ring + 1)) / rings;
    for (let band = Math.floor(bottom); band < Math.min(BANDS, Math.ceil(top)); band++) {
      const part = (Math.min(top, band + 1) - Math.max(bottom, band)) / (top - bottom);
      for (let m = 0; m < moments; m++) {
        (values[ring * moments + m] as number) += (fine[band * moments + m] as number) * part;
      }
    }
  }
  const sorted = Float32Array.from(values).sort();
  const most = sorted.at(-1) || 1;
  const limit = Math.min(floor * most, sorted[Math.floor(sorted.length * (1 - share))] as number);
  return {
    level: (moment, ring) => {
      const value = values[ring * moments + moment] as number;
      if (value <= limit || limit >= most) return 0;
      const now = passage.heard((moment + 0.5) / moments);
      return now * ((value - limit) / (most - limit)) ** contrast;
    },
    pitch: (ring) => (high - ((high - low) * (ring + 0.5)) / rings) / BANDS,
  };
}
