import { createRandom } from '../../audio/random.ts';
import { apart, meanOf } from '../cuts.ts';
import { between, FEATURES } from '../features.ts';
import { perInk, Shapes } from '../geometry.ts';
import { loudParts, threeRegisters } from '../levels.ts';
import { type Frame, frameOf, spreadPitch, toPage } from '../local.ts';
import { smooth } from '../passage.ts';
import { type ArtInput, clamp, type Family, lerp, reader } from '../types.ts';

/** What is let go at an attack, and the way it drifts through the rest of the sound. */
export const trails: Family = {
  id: 'trails',
  name: 'Trails',
  hint: 'Fine lines that leave their moment and are turned aside by what sounds around them.',
  forms: [
    {
      id: 'comets',
      name: 'Comets',
      hint: 'One heavy trail for each attack, as wide as it is strong. None runs into another.',
      marks: ['mark.density', 'mark.opacity'],
      start: {
        params: { trails: 170, length: 70, weight: 34, swerve: 62, gap: 5, taper: 72 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
    {
      id: 'plumes',
      name: 'Plumes',
      hint: 'A feather from the first sound to the last. Its barbs are long on one side where lows are loud, on the other where highs are, and part at every strong attack.',
      marks: ['mark.density', 'mark.opacity'],
      start: {
        params: { feathers: 1, trails: 150, length: 125, weight: 4.4, swerve: 60, taper: 70 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'feathers',
      label: 'Feathers',
      min: 1,
      max: 12,
      step: 1,
      hint: 'Equal parts of the music, one feather each.',
      forms: ['plumes'],
    },
    {
      id: 'trails',
      label: 'Trails',
      min: 5,
      max: 400,
      step: 1,
      hint: 'How many are let go in all, or barbs on each side of a feather.',
    },
    {
      id: 'length',
      label: 'Length',
      min: 25,
      max: 150,
      step: 1,
      unit: '%',
      hint: 'How far they get, or how broad a feather is.',
      live: true,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 1,
      max: 80,
      step: 0.2,
      hint: 'Width of the heaviest trail.',
      vary: 0.05,
      live: true,
    },
    {
      id: 'swerve',
      label: 'Swerve',
      min: -100,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far the sound turns them out of their way, and to which side.',
      vary: 0.2,
      live: true,
    },
    {
      id: 'gap',
      label: 'Gap',
      min: 1,
      max: 30,
      step: 0.5,
      hint: 'Paper that stays free around each trail.',
      forms: ['comets'],
    },
    {
      id: 'taper',
      label: 'Taper',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much of a trail thins out to its end.',
      vary: 0.1,
      live: true,
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const shapes = perInk(() => new Shapes());
    if (input.form === 'plumes') drawPlumes(input, frame, shapes);
    else drawComets(input, frame, shapes);
    return toPage(shapes.layers(), input.box, input.unit, frame);
  },
};

type Sink = ReturnType<typeof perInk<Shapes>>;

/** Which way something drifts at a place: on with time, and aside by how loud it is there. */
function drift({ passage, dial, reading }: ArtInput, frame: Frame) {
  const grid = passage.grid(64, 32, reading, 0.03, 0.07);
  const onward = frame.tall ? Math.PI / 2 : 0;
  // Up is towards the highs in a wide frame, and right in a tall one.
  return (x: number, y: number, time: number) => {
    const level = grid.at(clamp(frame.time(x, y)), clamp(frame.pitch(x, y)));
    return onward - (dial('swerve', time) / 100) * (level * 2.6 - 0.75) * 1.5;
  };
}

/** Width along a trail: a round head, then a long thinning tail. */
const swell = (share: number, taper: number, length: number, width: number) => {
  const head = Math.min(1, (share * length) / Math.max(1, width / 2));
  const tail = taper <= 0 ? 1 : Math.min(1, (1 - share) / taper);
  return Math.sqrt(1 - (1 - head) ** 2) * tail ** 0.8;
};

const inside = (frame: Frame, x: number, y: number, room: number) =>
  x >= room && y >= room && x <= frame.width - room && y <= frame.height - room;

function drawComets(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { passage, dial, ink: inkOf } = input;
  const get = reader(input.params);
  const random = createRandom(input.seed ^ 0x4c0e);
  const wanted = Math.round(get('trails'));
  const moments = passage.landmarks(160).sort((a, b) => b.strength - a.strength);
  if (!moments.length) return;
  const spread = spreadPitch(moments);
  const aim = drift(input, frame);
  const gap = get('gap');
  const step = 5;

  // Which trail has been where, in small cells, so that a new one can see it coming.
  const cell = 24;
  const [columns, rows] = [Math.ceil(frame.width / cell) + 1, Math.ceil(frame.height / cell) + 1];
  const taken: number[][] = Array.from({ length: columns * rows }, () => []);
  let widest = 0;
  const free = (x: number, y: number, room: number) => {
    const reach = room + widest;
    const [c0, c1] = [Math.max(0, Math.floor((x - reach) / cell)), Math.floor((x + reach) / cell)];
    const [r0, r1] = [Math.max(0, Math.floor((y - reach) / cell)), Math.floor((y + reach) / cell)];
    for (let r = r0; r <= Math.min(rows - 1, r1); r++) {
      for (let c = c0; c <= Math.min(columns - 1, c1); c++) {
        const near = taken[r * columns + c] as number[];
        for (let i = 0; i < near.length; i += 3) {
          const dx = (near[i] as number) - x;
          const dy = (near[i + 1] as number) - y;
          const limit = room + (near[i + 2] as number);
          if (dx * dx + dy * dy < limit * limit) return false;
        }
      }
    }
    return true;
  };

  let drawn = 0;
  for (let i = 0; drawn < wanted && i < wanted * 5; i++) {
    const moment = moments[i % moments.length] as (typeof moments)[number];
    const { time, strength } = moment;
    const round = Math.floor(i / moments.length);
    // The first trail of an attack starts where it sounds. Later ones are lighter and start around it.
    const scatter = round === 0 ? 0.04 : 0.09 + round * 0.09;
    const pitch = clamp(spread(moment.pitch) + (random() - 0.5) * scatter * 2);
    const start = clamp(time + (random() - 0.5) * scatter * 0.5);
    const [x0, y0] = frame.place(lerp(0.02, 0.9, start), lerp(0.05, 0.95, pitch));
    const rank = i / wanted;
    const width = Math.max(
      1.2,
      dial('weight', time) * lerp(1, 0.14, Math.min(1, rank * 1.4) ** 0.5) * lerp(0.6, 1, strength),
    );
    const length = (dial('length', time) / 100) * frame.short * lerp(1, 0.4, Math.min(1, rank));
    const xy: number[] = [];
    let [x, y] = [x0, y0];
    for (let far = 0; far <= length; far += step) {
      if (!inside(frame, x, y, width / 2) || !free(x, y, width / 2 + gap)) break;
      xy.push(x, y);
      const angle = aim(x, y, time);
      x += Math.cos(angle) * step;
      y += Math.sin(angle) * step;
    }
    // Stumps would look like dirt.
    if (xy.length / 2 < Math.max(12, (width * 5) / step)) continue;
    const count = xy.length / 2;
    const own = (count - 1) * step;
    const taper = dial('taper', time) / 100;
    const widths = Array.from({ length: count }, (_, k) =>
      Math.max(0.3, width * swell(k / (count - 1), taper, own, width)),
    );
    widest = Math.max(widest, width / 2);
    for (let k = 0; k < count; k++) {
      const [px, py] = [xy[k * 2] as number, xy[k * 2 + 1] as number];
      taken[Math.floor(py / cell) * columns + Math.floor(px / cell)]?.push(
        px,
        py,
        (widths[k] as number) / 2,
      );
    }
    shapes.of(inkOf({ time, pitch, level: clamp(1 - rank) })).ribbon(time, xy, widths);
    drawn++;
  }
}

/**
 * A feather. The quill is the music from its first sound to the tip, bent by
 * how bright it is. On one side the barbs are as long as the lows are loud, on
 * the other as the highs are. Every strong attack parts them.
 */
function drawPlumes(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const random = createRandom(input.seed ^ 0x92e1);
  const count = Math.round(get('feathers'));
  // Side by side, in as many rows as leave each the most room. A feather is about a third as wide as long.
  let [across, best] = [1, 0];
  for (let c = 1; c <= count; c++) {
    const size = Math.min((frame.short / c) * 2.6, frame.long / Math.ceil(count / c));
    if (size > best) [across, best] = [c, size];
  }
  const rows = Math.ceil(count / across);
  const [slot, long] = [frame.short / across, frame.long / rows];
  const [lows, , highs] = threeRegisters(passage, 512, reading).map((track) =>
    between(smooth(track, 512, 1, 3)),
  ) as [(time: number) => number, unknown, (time: number) => number];
  const bright = FEATURES.brightness.read(passage);
  const loud = between(loudParts(passage, 512, reading));
  const attacks = apart(passage, 26 + count * 6)
    .map(({ time }) => time)
    .sort((a, b) => a - b);

  for (let n = 0; n < count; n++) {
    const [from, to] = [n / count, (n + 1) / count];
    const timeAt = (v: number) => lerp(from, to, clamp(v));
    const steps = 90;
    // The quill in its own space: up from 0 to 1, aside in the same measure.
    const spine: [number, number][] = [];
    let [x, y, lean] = [0, 0, 0];
    for (let i = 0; i <= steps; i++) {
      spine.push([x, y]);
      const time = timeAt(i / steps);
      const around = meanOf(bright, Math.max(0, time - 0.09), Math.min(1, time + 0.09)) - 0.5;
      // Bends slowly, as something stiff does, and droops a little to the tip.
      const pull = (dial('swerve', time) / 100) * (around * 1.5 + 0.9 * (i / steps - 0.35));
      lean += (pull - lean) * 0.08;
      x += Math.sin(lean) / steps;
      y += Math.cos(lean) / steps;
    }
    const spot = (v: number): [number, number, number] => {
      const at = clamp(v) * steps;
      const i = Math.min(steps - 1, Math.floor(at));
      const [[ax, ay], [bx, by]] = [spine[i], spine[i + 1]] as [[number, number], [number, number]];
      return [lerp(ax, bx, at - i), lerp(ay, by, at - i), Math.atan2(bx - ax, by - ay)];
    };

    interface Hair {
      xy: number[];
      weight: number;
      time: number;
      pitch: number;
      level: number;
    }
    const hairs: Hair[] = [];
    const own = attacks
      .filter((time) => time >= from && time < to)
      .map((time) => (time - from) * count);
    const barbs = Math.max(8, Math.round((get('trails') * 2) / count ** 0.5));
    for (const side of [-1, 1]) {
      for (let i = 0; i < barbs; i++) {
        const v = lerp(0.13, 0.995, (i + 0.5) / barbs);
        const time = timeAt(v);
        const level = (side < 0 ? lows : highs)(time);
        // Broad below the middle, narrow at the tip, and short down at the quill.
        const vane = Math.sin(Math.PI * clamp((v - 0.06) / 0.94) ** 0.72) ** 0.7 * 0.94 + 0.06;
        // Barbs between two attacks hold together and lie towards the middle of their group.
        const next = own.findIndex((cut) => cut > v);
        const low = next === 0 ? 0.1 : (own.at(next < 0 ? -1 : next - 1) ?? 0.1);
        const high = next < 0 ? 1 : (own[next] as number);
        const place = clamp((v - low) / Math.max(1e-3, high - low));
        const zip = (0.5 - place) * Math.min(0.5, (high - low) * 5);
        const length =
          (dial('length', time) / 100) *
          0.42 *
          vane *
          lerp(0.24, 1, level) *
          (1 - 0.2 * Math.abs(place - 0.5)) *
          lerp(0.93, 1, random());
        let [px, py, angle] = spot(v);
        const start = angle + side * (lerp(1.02, 0.42, v ** 1.6) - zip * 0.4);
        const bends = Math.max(8, Math.min(22, Math.round((length * long) / 14)));
        const xy = [px, py];
        for (let k = 0; k < bends; k++) {
          const share = (k + 0.5) / bends;
          // Off the quill at an angle, then up along it.
          angle = start - side * (0.62 + zip * 0.9) * share ** 1.4;
          px += (Math.sin(angle) * length) / bends;
          py += (Math.cos(angle) * length) / bends;
          xy.push(px, py);
        }
        hairs.push({
          ...{ xy, time, weight: dial('weight', time) * lerp(0.4, 1, loud(time)) },
          ...{ pitch: side < 0 ? 0.18 : 0.84, level },
        });
      }
    }

    // As large as its place allows, whatever way it bends.
    let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
    const see = (px: number, py: number) => {
      [left, right] = [Math.min(left, px), Math.max(right, px)];
      [low, high] = [Math.min(low, py), Math.max(high, py)];
    };
    for (const [px, py] of spine) see(px, py);
    for (const { xy } of hairs)
      for (let k = 0; k < xy.length; k += 2) see(xy[k] as number, xy[k + 1] as number);
    const margin = Math.min(slot * 0.06, 14) + 4;
    const scale = Math.min(
      (slot - margin * 2) / (right - left),
      (long - margin * 2) / (high - low),
    );
    const page = (px: number, py: number): [number, number] => {
      // Read like a page: along each row, then on to the next.
      const [column, row] = frame.tall
        ? [n % across, rows - 1 - Math.floor(n / across)]
        : [Math.floor(n / rows), n % rows];
      const off = (column + 0.5) * slot + (px - (left + right) / 2) * scale;
      const up = (row + 0.5) * long + (py - (low + high) / 2) * scale;
      return frame.tall ? [off, frame.height - up] : [up, off];
    };
    const thin = Math.min(1, scale / 700);
    // Barbs may close up to a solid vane, but not run over each other's neighbours.
    const most = Math.max(1.5, (scale / barbs) * 2.4);
    for (const { xy, weight, time, pitch, level } of hairs) {
      const points: number[] = [];
      for (let k = 0; k < xy.length; k += 2)
        points.push(...page(xy[k] as number, xy[k + 1] as number));
      const total = points.length / 2;
      const taper = dial('taper', time) / 100;
      const widths = Array.from({ length: total }, (_, k) =>
        Math.max(
          0.3,
          Math.min(most, weight * thin) *
            (taper <= 0 ? 1 : Math.min(1, (1 - k / (total - 1)) / taper)) ** 0.7,
        ),
      );
      shapes.of(inkOf({ time, pitch, level })).ribbon(time, points, widths);
    }
    // The quill itself, in pieces, so that it lights up as it sounds.
    const quill = spine.flatMap(([px, py]) => page(px, py));
    const widths = spine.map((_, i) => {
      const heavy = Math.min(8, dial('weight', timeAt(i / steps)) * thin);
      return Math.max(0.6, (2 + heavy * 2.4) * (1 - i / steps) ** 0.6);
    });
    for (let i = 0; i < steps; i += 10) {
      const time = timeAt((i + 5) / steps);
      const ink = inkOf({ time, pitch: 0.5, level: loud(time) });
      shapes.of(ink).ribbon(time, quill, widths, i, Math.min(steps, i + 10));
    }
  }
}
