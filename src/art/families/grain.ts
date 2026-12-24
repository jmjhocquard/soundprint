import { createRandom } from '../../audio/random.ts';
import { apart, meanOf } from '../cuts.ts';
import { between, FEATURES } from '../features.ts';
import { Dots, perInk } from '../geometry.ts';
import { loudParts } from '../levels.ts';
import { type Frame, frameOf, spreadPitch, toPage } from '../local.ts';
import { smooth } from '../passage.ts';
import { type ArtInput, clamp, ease, type Family, lerp, reader } from '../types.ts';

/** Thousands of single grains. No line, no edge, only how close they lie. */
export const grain: Family = {
  id: 'grain',
  name: 'Grain',
  hint: 'Loose grains that gather into figures: thrown by attacks, or lying in the shade of a planet.',
  forms: [
    {
      id: 'planets',
      name: 'Planets',
      hint: 'A planet larger than the sheet, with the music as its bands from pole to pole. The strongest moments are its moons.',
      marks: ['mark.size', 'mark.density', 'mark.opacity'],
      start: {
        params: { figures: 7, spacing: 4, size: 160, spread: 30, light: 48 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
    {
      id: 'spray',
      name: 'Spray',
      hint: 'Each attack flicks a handful of grains across the sheet, further the stronger it is. High ones fly on in time, low ones back.',
      marks: ['mark.size', 'mark.density', 'mark.opacity'],
      start: {
        params: { figures: 16, spacing: 5, size: 120, spread: 16, throw: 88 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'figures',
      label: 'Figures',
      min: 1,
      max: 80,
      step: 1,
      hint: 'How many of the strongest moments become one.',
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
      min: 60,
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
    const draw = { planets: drawPlanets, spray: drawSpray }[input.form];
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
  const tries = Math.round(((area.width * area.height) / spacing ** 2) * 4);
  const before = new Int32Array(tries);
  const xs = new Float64Array(tries);
  const ys = new Float64Array(tries);
  let count = 0;
  const hasRoom = (x: number, y: number, room: number): boolean => {
    const [c0, c1] = [Math.floor((x - room) / spacing), Math.floor((x + room) / spacing)];
    const [r0, r1] = [Math.floor((y - room) / spacing), Math.floor((y + room) / spacing)];
    const [left, right] = [Math.max(0, c0), Math.min(columns - 1, c1)];
    const limit = room * room;
    for (let r = Math.max(0, r0); r <= Math.min(rows - 1, r1); r++) {
      for (let k = r * columns + left; k <= r * columns + right; k++) {
        for (let i = last[k] as number; i >= 0; i = before[i] as number) {
          const dx = (xs[i] as number) - x;
          const dy = (ys[i] as number) - y;
          if (dx * dx + dy * dy < limit) return false;
        }
      }
    }
    return true;
  };
  for (let i = 0; i < tries; i++) {
    const x = random() * area.width;
    const y = random() * area.height;
    const dark = tone(area.x + x, area.y + y);
    // Light tones need few throws, because hardly any would find room.
    if (dark < 0.004 || random() > dark * 3) continue;
    if (!hasRoom(x, y, Math.min(spacing * 9, spacing / Math.sqrt(dark)))) continue;
    const cell = Math.floor(y / spacing) * columns + Math.floor(x / spacing);
    before[count] = last[cell] as number;
    last[cell] = count;
    xs[count] = x;
    ys[count] = y;
    count++;
    keep(area.x + x, area.y + y, dark);
  }
}

/**
 * One planet far too large for the sheet, cut off by it on two sides, and its
 * moons in the space that is left. Its bands are the music from pole to pole.
 */
function drawPlanets(input: ArtInput, frame: Frame, dots: Sink): void {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const random = createRandom(input.seed ^ 0x2b8f);
  const spacing = closest(frame, get('spacing'));
  // Smoothed a little, for bands that can be told apart from far away.
  const loud = between(smooth(loudParts(passage, 256, reading), 256, 1, 2));
  const bright = FEATURES.brightness.read(passage);
  const half = (from: number, read: (time: number) => number) => meanOf(read, from, from + 0.5);
  // It lies where the music is louder: in the first half of the sheet or the second.
  const late = half(0.5, loud) >= half(0, loud);
  const high = half(0.5, bright) >= half(0, bright);
  const light = (get('light') * Math.PI) / 180;
  const radius = Math.min(frame.short * 0.74, frame.long * 0.52);
  const along = late ? 0.76 : 0.24;
  const aside = high ? 0.8 : 0.2;
  const [cx, cy] = frame.tall
    ? [aside * frame.width, along * frame.height]
    : [along * frame.width, (high ? 0.86 : 0.14) * frame.height];
  // From the lower right corner only the lit side would show, so there the light comes from below.
  const below = cx > frame.width / 2 && cy > frame.height / 2;
  const sun = [-Math.sin(light) * 0.93, Math.cos(light) * (below ? 0.93 : -0.93), 0.36] as const;
  // The poles lean with the light, so that the bands never lie level.
  const tilt = 0.42 * (high ? 1 : -1);
  const axis = [Math.sin(tilt) * 0.96, -Math.cos(tilt) * 0.96, 0.28] as const;

  interface Body {
    x: number;
    y: number;
    radius: number;
    time?: number;
    pitch: number;
    strength: number;
  }
  const bodies: Body[] = [{ x: cx, y: cy, radius, pitch: 0.5, strength: 1 }];
  // Moons lie on one orbit, in the order in which they sound.
  const moments = apart(passage, Math.round(get('figures')));
  const spread = spreadPitch(moments);
  const spots: [number, number, number][] = [];
  for (let i = 0; i < 720; i++) {
    const angle = (i / 720) * Math.PI * 2;
    for (const orbit of [1.22, 1.36, 1.52]) {
      const [x, y] = [cx + Math.cos(angle) * radius * orbit, cy + Math.sin(angle) * radius * orbit];
      const room = Math.min(x, y, frame.width - x, frame.height - y);
      if (room > frame.short * 0.03) spots.push([x, y, orbit]);
    }
  }
  for (const { time, pitch, strength } of moments) {
    const rank = bodies.length - 1;
    const size = frame.short * lerp(0.115, 0.014, (rank / Math.max(4, moments.length)) ** 0.5);
    const own = size * lerp(0.7, 1, strength);
    // The free place nearest to where the moment sounds.
    let best: [number, number] | undefined;
    let least = Infinity;
    for (const [x, y] of spots) {
      const room = Math.min(x, y, frame.width - x, frame.height - y);
      if (room < own * 1.15) continue;
      const far =
        Math.abs(frame.time(x, y) - time) + 0.6 * Math.abs(frame.pitch(x, y) - spread(pitch));
      if (far >= least) continue;
      const clear = bodies.every(
        (body) => Math.hypot(body.x - x, body.y - y) > body.radius + own * 1.7,
      );
      if (clear) [best, least] = [[x, y], far];
    }
    if (!best) continue;
    bodies.push({ x: best[0], y: best[1], radius: own, time, pitch: spread(pitch), strength });
  }

  for (const body of bodies) {
    const { strength } = body;
    const planet = body.time === undefined;
    /** Where a place on the planet lies between its poles, which is a moment of the music. */
    const momentAt = (dx: number, dy: number, dz: number) =>
      body.time ??
      clamp(Math.acos(clamp(dx * axis[0] + dy * axis[1] + dz * axis[2], -1, 1)) / Math.PI);
    const middle = body.time ?? 0.5;
    const stray = (dial('spread', middle) / 100) * (planet ? 0.22 : 0.5);
    const reach = body.radius * (1 + stray);
    const area = {
      x: Math.max(0, body.x - reach),
      y: Math.max(0, body.y - reach),
      width: Math.min(frame.width, body.x + reach) - Math.max(0, body.x - reach),
      height: Math.min(frame.height, body.y + reach) - Math.max(0, body.y - reach),
    };
    const tone = (x: number, y: number) => {
      const dx = (x - body.x) / body.radius;
      const dy = (y - body.y) / body.radius;
      const far = Math.sqrt(dx * dx + dy * dy);
      if (far >= 1) {
        // Dust that has left the ball, on the side away from the light.
        if (stray === 0 || far > 1 + stray) return 0;
        const away = -(dx * sun[0] + dy * sun[1]) / far / 0.93;
        return 0.24 * (1 - (far - 1) / stray) ** 3 * ease((away + 0.2) / 1.2);
      }
      const dz = Math.sqrt(1 - far * far);
      const shine = Math.max(0, dx * sun[0] + dy * sun[1] + dz * sun[2]);
      // A thin rim keeps the outline where the light is strongest.
      const rim = 0.2 * ease((far - 0.93) / 0.07);
      const shade = clamp(clamp(1.04 - shine * 1.1) ** 1.6 + rim);
      if (!planet) return shade;
      const level = loud(momentAt(dx, dy, dz));
      return clamp(shade ** 1.25 * lerp(0.85, 1.5, level) + 0.3 * level ** 3 * (1 - shade));
    };
    sow(random, area, spacing, tone, (x, y, dark) => {
      const dx = (x - body.x) / body.radius;
      const dy = (y - body.y) / body.radius;
      const time = momentAt(dx, dy, Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy)));
      const size = spacing * 0.34 * (dial('size', time) / 100);
      const r = Math.min(spacing * 0.8, size * lerp(0.6, 1.15, dark) * lerp(0.8, 1.2, random()));
      // The planet is cut by the sheet, so grains that would stick out are left away.
      if (x < r || y < r || x > frame.width - r || y > frame.height - r) return;
      const pitch = planet ? bright(time) : body.pitch;
      const level = planet ? loud(time) : clamp(strength * 0.35 + dark * 0.65);
      dots.of(inkOf({ time, pitch, level })).add(time, x, y, r);
    });
  }
}

/**
 * Grains flicked across the sheet from one side, where time runs. The
 * strongest attacks reach the other side. High ones fly on, low ones back.
 */
function drawSpray(input: ArtInput, frame: Frame, dots: Sink): void {
  const { passage, dial, ink: inkOf } = input;
  const get = reader(input.params);
  const random = createRandom(input.seed ^ 0x71c3);
  const spacing = closest(frame, get('spacing'));
  const moments = apart(passage, Math.round(get('figures')));
  const spread = spreadPitch(moments);
  const mass = (frame.width * frame.height) / spacing ** 2 / 1.9;
  const total = moments.reduce((sum, { strength }) => sum + strength ** 2, 0);
  moments.forEach(({ time, pitch, strength }, rank) => {
    const tone = spread(pitch);
    // Equal attacks still take turns in reaching far.
    const force = strength * lerp(1, 0.42, (rank / Math.max(4, moments.length)) ** 0.7);
    const reach = frame.short * (dial('throw', time) / 100) * 1.12 * lerp(0.2, 1, force ** 1.3);
    const aim = (0.5 - tone) * 1.5;
    const open = lerp(0.03, 1.1, (dial('spread', time) / 100) ** 1.2);
    const size = spacing * 0.42 * (dial('size', time) / 100);
    const count = Math.round((mass * strength ** 2 * (0.45 + 0.55 * force)) / total);
    const from = frame.long * lerp(0.05, 0.95, time);
    for (let i = 0; i < count; i++) {
      // Two draws added together lie mostly in the middle of the throw.
      const angle = aim + (random() + random() - 1) * open;
      const far = random() ** 1.6;
      const across = frame.short * 0.03 + Math.cos(angle) * far * reach;
      const along = from - Math.sin(angle) * far * reach;
      const [x, y] = frame.tall ? [across, along] : [along, frame.height - across];
      const lot = random();
      // Mostly dust, a few splashes, heavy near the hand and light far out.
      const r =
        size * (0.35 + 0.9 * lot ** 3 + (lot > 0.991 ? 3.2 * strength : 0)) * lerp(1.3, 0.6, far);
      if (x < r || y < r || x > frame.width - r || y > frame.height - r) continue;
      const level = clamp(strength * (1 - far * 0.8));
      dots.of(inkOf({ time, pitch: tone, level })).add(time, x, y, r);
    }
  });
}
