import { createRandom } from '../../audio/random.ts';
import { figuresOf } from '../figures.ts';
import { Dots, perInk } from '../geometry.ts';
import { type Frame, frameOf, toPage } from '../local.ts';
import { Passage } from '../passage.ts';
import { type ArtInput, clamp, ease, type Family, lerp, reader } from '../types.ts';

/** Thousands of single grains. No line, no edge, only how close they lie. */
export const grain: Family = {
  id: 'grain',
  name: 'Grain',
  hint: 'Loose grains that gather into figures: thrown by attacks, or shaken into place by notes.',
  forms: [
    {
      id: 'plate',
      name: 'Plate',
      hint: 'Sand on a plate that rings with the strongest notes of each part. It rests where the plate is still.',
      marks: ['mark.size', 'mark.density', 'mark.opacity'],
      start: {
        params: { pieces: 1, notes: 2, fineness: 60, spacing: 3.8, size: 140, spread: 44 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
    {
      id: 'planets',
      name: 'Planets',
      hint: 'Every strong moment is a ball of dust, as large as it is strong, in light from one side.',
      marks: ['mark.size', 'mark.density', 'mark.opacity'],
      start: {
        params: { figures: 4, spacing: 4, size: 165, spread: 40, light: 48 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
    {
      id: 'spray',
      name: 'Spray',
      hint: 'Each attack throws a handful of grains, further and thicker the stronger it is.',
      marks: ['mark.size', 'mark.density', 'mark.opacity'],
      start: {
        params: { figures: 12, spacing: 5, size: 120, spread: 24, throw: 85 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'pieces',
      label: 'Plates',
      min: 1,
      max: 30,
      step: 1,
      hint: 'Equal parts of the music, one plate each.',
      forms: ['plate'],
      vary: 0,
    },
    {
      id: 'notes',
      label: 'Notes',
      min: 1,
      max: 6,
      step: 1,
      hint: 'How many of the strongest notes ring together.',
      forms: ['plate'],
    },
    {
      id: 'fineness',
      label: 'Fineness',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Large simple figures or small intricate ones, like a higher or lower octave.',
      forms: ['plate'],
      vary: 0.2,
    },
    {
      id: 'figures',
      label: 'Figures',
      min: 1,
      max: 80,
      step: 1,
      hint: 'How many of the strongest moments become one.',
      forms: ['planets', 'spray'],
    },
    {
      id: 'spacing',
      label: 'Spacing',
      min: 3.5,
      max: 16,
      step: 0.1,
      hint: 'Distance between grains where they lie closest.',
      vary: 0.05,
    },
    {
      id: 'size',
      label: 'Size',
      min: 30,
      max: 220,
      step: 1,
      unit: '%',
      hint: 'Size of the grains.',
      vary: 0.06,
      live: true,
    },
    {
      id: 'spread',
      label: 'Spread',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far grains stray.',
      live: true,
    },
    {
      id: 'light',
      label: 'Light',
      min: -170,
      max: 170,
      step: 1,
      unit: '°',
      hint: 'Side the light comes from.',
      forms: ['planets'],
      vary: 0.2,
    },
    {
      id: 'throw',
      label: 'Throw',
      min: 5,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far the strongest attack throws.',
      forms: ['spray'],
      live: true,
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const dots = perInk(() => new Dots());
    const draw = { plate: drawPlates, planets: drawPlanets, spray: drawSpray }[input.form];
    draw?.(input, frame, dots);
    return toPage(dots.layers(), input.box, input.unit);
  },
};

type Sink = ReturnType<typeof perInk<Dots>>;

/** Grains never lie closer than this, so that no setting can ask for more than a sheet can hold. */
const closest = (frame: Frame, spacing: number) =>
  Math.max(spacing, Math.sqrt((frame.width * frame.height) / 90_000));

/**
 * Throws grains at an area and keeps those that have room. The room each one
 * needs shrinks as the tone gets darker, which gives an even, unpatterned
 * spread at every tone (dart throwing, Cook 1986, with a changing radius).
 */
function sow(
  random: () => number,
  area: { x: number; y: number; width: number; height: number },
  spacing: number,
  tone: (x: number, y: number) => number,
  keep: (x: number, y: number, tone: number) => void,
): void {
  const columns = Math.ceil(area.width / spacing) + 1;
  const rows = Math.ceil(area.height / spacing) + 1;
  // The last grain in each cell, and for each grain the one before it in its cell.
  const last = new Int32Array(columns * rows).fill(-1);
  const before: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  const tries = Math.round(((area.width * area.height) / spacing ** 2) * 4);
  for (let i = 0; i < tries; i++) {
    const [x, y] = [random() * area.width, random() * area.height];
    const dark = tone(area.x + x, area.y + y);
    // Light tones need few throws, because hardly any would find room.
    if (dark < 0.004 || random() > dark * 3) continue;
    const room = Math.min(spacing * 9, spacing / Math.sqrt(dark));
    const [c, r] = [Math.floor(x / spacing), Math.floor(y / spacing)];
    const reach = Math.ceil(room / spacing);
    let free = true;
    for (let gy = Math.max(0, r - reach); gy <= Math.min(rows - 1, r + reach) && free; gy++) {
      for (let gx = Math.max(0, c - reach); gx <= Math.min(columns - 1, c + reach) && free; gx++) {
        let k = last[gy * columns + gx] as number;
        while (k >= 0) {
          const [dx, dy] = [(xs[k] as number) - x, (ys[k] as number) - y];
          if (dx * dx + dy * dy < room * room) free = false;
          k = before[k] as number;
        }
      }
    }
    if (!free) continue;
    before.push(last[r * columns + c] as number);
    last[r * columns + c] = xs.length;
    xs.push(x);
    ys.push(y);
    keep(area.x + x, area.y + y, dark);
  }
}

/** Ways a plate can ring, lowest first. The pitch of each goes with n x n + m x m (Chladni, 1787). */
const MODES = Array.from({ length: 9 }, (_, n) =>
  Array.from({ length: n + 1 }, (_, m) => [n + 1, m]),
)
  .flat()
  .filter(([n, m]) => n !== m && (n as number) + (m as number) > 1)
  .sort(([a = 0, b = 0], [c = 0, d = 0]) => a * a + b * b - c * c - d * d || a - c) as [
  number,
  number,
][];

function drawPlates(input: ArtInput, frame: Frame, dots: Sink): void {
  const { passage, dial, ink: inkOf } = input;
  const get = reader(input.params);
  const random = createRandom(input.seed ^ 0x5a9d);
  const count = Math.round(get('pieces'));
  let columns = 1;
  let best = 0;
  for (let c = 1; c <= count; c++) {
    const size = Math.min(frame.width / c, frame.height / Math.ceil(count / c));
    if (size > best) [best, columns] = [size, c];
  }
  const rows = Math.ceil(count / columns);
  const gutter = count > 1 ? Math.min(frame.short * 0.045, best * 0.14) : 0;
  const width = (frame.width - gutter * (columns - 1)) / columns;
  const height = (frame.height - gutter * (rows - 1)) / rows;
  const spacing = closest(frame, get('spacing'));
  const { from, to } = passage.range;

  for (let n = 0; n < count; n++) {
    const part = new Passage(passage.map, {
      from: from + ((to - from) * n) / count,
      to: from + ((to - from) * (n + 1)) / count,
    });
    const time = (n + 0.5) / count;
    const chroma = new Float32Array(12);
    const own = new Float32Array(passage.map.rmsEnvelope.length);
    for (let k = 0; k < 12; k++) {
      own.forEach((_, i) => {
        own[i] = passage.map.chroma[i * 12 + k] as number;
      });
      chroma[k] = part.track(own, 1)[0] as number;
    }
    const notes = [...chroma.keys()]
      .sort((a, b) => (chroma[b] as number) - (chroma[a] as number) || a - b)
      .slice(0, Math.round(get('notes')))
      .filter((k) => (chroma[k] as number) > 0);
    if (!notes.length) continue;
    const loudest = chroma[notes[0] as number] as number;
    // Bright sounds ring in a higher octave than dull ones, so equal notes still differ.
    const bright = ((part.track(passage.map.centroid, 1)[0] as number) - 0.5) * 0.8;
    const octave = Math.round(clamp(get('fineness') / 100 + bright) * (MODES.length - 12));
    const waves = notes.map((k) => {
      const [a, b] = MODES[octave + k] as [number, number];
      // More waves along the long side, so that the figure is not stretched.
      const [wide, tall] = [width / Math.min(width, height), height / Math.min(width, height)];
      return {
        a: [Math.round(a * wide), Math.round(b * tall)] as const,
        b: [Math.round(b * wide), Math.round(a * tall)] as const,
        // Which of the two still figures of a pair shows up depends on the note.
        sign: k % 2 ? 1 : -1,
        // The strongest note draws the figure and the others bend it.
        share: ((chroma[k] as number) / loudest) ** 3,
      };
    });
    const total = waves.reduce((sum, { share }) => sum + share, 0);
    const area = {
      x: (n % columns) * (width + gutter),
      y: Math.floor(n / columns) * (height + gutter),
      ...{ width, height },
    };
    // Measured once on a fine grid, because every throw asks for it.
    const [across, down] = [Math.ceil(width / 3) + 1, Math.ceil(height / 3) + 1];
    const still = new Float32Array(across * down);
    for (const { a, b, sign, share } of waves) {
      const wave = (count: number, turns: number) =>
        Float64Array.from({ length: count }, (_, i) =>
          Math.cos((turns * Math.PI * i) / (count - 1)),
        );
      const [ax, ay] = [wave(across, a[0]), wave(down, a[1])];
      const [bx, by] = [wave(across, b[0]), wave(down, b[1])];
      for (let r = 0; r < down; r++) {
        for (let c = 0; c < across; c++) {
          (still[r * across + c] as number) +=
            (share / total) *
            ((ax[c] as number) * (ay[r] as number) + sign * (bx[c] as number) * (by[r] as number));
        }
      }
    }
    const move = (x: number, y: number) => {
      const [u, v] = [((x - area.x) / width) * (across - 1), ((y - area.y) / height) * (down - 1)];
      const [c, r] = [Math.min(across - 2, Math.floor(u)), Math.min(down - 2, Math.floor(v))];
      const at = (dc: number, dr: number) => still[(r + dr) * across + c + dc] as number;
      return Math.abs(
        lerp(lerp(at(0, 0), at(1, 0), u - c), lerp(at(0, 1), at(1, 1), u - c), v - r),
      );
    };
    const stray = 0.02 + (dial('spread', time) / 100) ** 1.5 * 0.55;
    const size = spacing * 0.36 * (dial('size', time) / 100);
    const level = clamp(
      (part.loudness(1)[0] as number) * (chroma[notes[0] as number] as number) * 6,
    );
    const register = notes.map((k) => k / 11);
    sow(
      random,
      area,
      spacing,
      (x, y) => Math.exp(-((move(x, y) / stray) ** 2)),
      (x, y, dark) => {
        const radius = Math.min(
          spacing * 0.75,
          size * lerp(0.55, 1.05, dark) * lerp(0.75, 1.25, random()),
        );
        const which = Math.floor(random() * register.length);
        const pitch = register[which] as number;
        dots
          .of(inkOf({ time: timeIn(n, count, (y - area.y) / height), pitch, level: level * dark }))
          .add(
            timeIn(n, count, (y - area.y) / height),
            clamp(x, radius, frame.width - radius),
            clamp(y, radius, frame.height - radius),
            radius,
          );
      },
    );
  }
}

const timeIn = (piece: number, count: number, share: number) => clamp((piece + share) / count);

function drawPlanets(input: ArtInput, frame: Frame, dots: Sink): void {
  const { passage, dial, ink: inkOf } = input;
  const get = reader(input.params);
  const random = createRandom(input.seed ^ 0x2b8f);
  const spacing = closest(frame, get('spacing'));
  const light = (get('light') * Math.PI) / 180;
  const sun = [-Math.sin(light) * 0.95, -Math.cos(light) * 0.95, 0.31] as const;
  const balls = figuresOf(passage, frame, get('figures'), 0.96);
  for (const ball of balls) {
    const { time, pitch, strength, radius } = ball;
    const stray = (dial('spread', time) / 100) * 0.5;
    const size = spacing * 0.34 * (dial('size', time) / 100);
    const reach = radius * (1 + stray);
    const area = {
      x: Math.max(0, ball.x - reach),
      y: Math.max(0, ball.y - reach),
      width: Math.min(frame.width, ball.x + reach) - Math.max(0, ball.x - reach),
      height: Math.min(frame.height, ball.y + reach) - Math.max(0, ball.y - reach),
    };
    const tone = (x: number, y: number) => {
      const [dx, dy] = [(x - ball.x) / radius, (y - ball.y) / radius];
      const far = Math.hypot(dx, dy);
      if (far >= 1) {
        // Dust that has left the ball, on the side away from the light.
        if (stray === 0 || far > 1 + stray) return 0;
        const away = -(dx * sun[0] + dy * sun[1]) / far / 0.95;
        return 0.3 * (1 - (far - 1) / stray) ** 3 * ease((away + 0.2) / 1.2);
      }
      const dz = Math.sqrt(1 - far * far);
      const shine = Math.max(0, dx * sun[0] + dy * sun[1] + dz * sun[2]);
      return clamp(1.04 - shine * 1.12) ** 1.7;
    };
    sow(random, area, spacing, tone, (x, y, dark) => {
      const r = Math.min(spacing * 0.8, size * lerp(0.6, 1.15, dark) * lerp(0.8, 1.2, random()));
      dots
        .of(inkOf({ time, pitch, level: clamp(strength * 0.35 + dark * 0.65) }))
        .add(time, clamp(x, r, frame.width - r), clamp(y, r, frame.height - r), r);
    });
  }
}

function drawSpray(input: ArtInput, frame: Frame, dots: Sink): void {
  const { passage, dial, ink: inkOf } = input;
  const get = reader(input.params);
  const random = createRandom(input.seed ^ 0x71c3);
  const spacing = closest(frame, get('spacing'));
  const moments = figuresOf(passage, frame, get('figures'), 1, 0.35);
  const mass = (frame.width * frame.height) / spacing ** 2 / 1.6;
  const total = moments.reduce((sum, { strength }) => sum + strength ** 2, 0);
  for (const { x: cx, y: cy, time, pitch, strength } of moments) {
    const reach = frame.short * (dial('throw', time) / 100) * lerp(0.35, 1.1, strength ** 1.5);
    // The pitch of an attack decides which way it throws.
    const aim = pitch * Math.PI * 2 + (time < 0.5 ? 0.6 : 3.4);
    const open = lerp(0.1, Math.PI, (dial('spread', time) / 100) ** 1.2);
    const size = spacing * 0.42 * (dial('size', time) / 100);
    const count = Math.round((mass * strength ** 2) / total);
    for (let i = 0; i < count; i++) {
      // Two draws added together lie mostly in the middle of the cone.
      const angle = aim + (random() + random() - 1) * open;
      const far = random() ** 1.9;
      const x = cx + Math.cos(angle) * far * reach;
      const y = cy + Math.sin(angle) * far * reach;
      const lot = random();
      // Mostly dust, a few splashes, heavy near the hand and light far out.
      const r =
        size * (0.35 + 0.9 * lot ** 3 + (lot > 0.991 ? 3.2 * strength : 0)) * lerp(1.3, 0.6, far);
      if (x < r || y < r || x > frame.width - r || y > frame.height - r) continue;
      dots.of(inkOf({ time, pitch, level: clamp(strength * (1 - far * 0.8)) })).add(time, x, y, r);
    }
  }
}
