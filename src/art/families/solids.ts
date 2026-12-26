import { perInk, Shapes } from '../geometry.ts';
import { type Frame, frameOf, toPage } from '../local.ts';
import { cutAway, extent, inset, type Outline } from '../polygon.ts';
import { type ArtInput, clamp, type Family, lerp, reader } from '../types.ts';

/** Drawings with height, seen from above at a slant, as architects draw. */
export const solids: Family = {
  id: 'solids',
  name: 'Solids',
  hint: 'The sound as something built. Time and pitch are the ground it stands on, and loudness is its height.',
  forms: [
    {
      id: 'cubes',
      name: 'Cubes',
      hint: 'Cubes piled up where it sounds, higher where it is loud. Silence leaves the ground bare.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { across: 7, height: 9, clear: 14, stripes: 5, weight: 45, tops: 2, gap: 6 },
        reading: { floor: 0.12, contrast: 1.7 },
      },
    },
  ],
  params: [
    {
      id: 'across',
      label: 'Cubes',
      min: 4,
      max: 30,
      step: 1,
      hint: 'Cubes on the short side of the frame.',
    },
    {
      id: 'height',
      label: 'Height',
      min: 1,
      max: 16,
      step: 1,
      hint: 'How many cubes stand on each other where it is loudest.',
      live: true,
    },
    {
      id: 'clear',
      label: 'Clearing',
      min: 0,
      max: 90,
      step: 1,
      unit: '%',
      hint: 'Leaves the ground bare where it is quieter than this.',
      live: true,
    },
    {
      id: 'stripes',
      label: 'Stripes',
      min: 1,
      max: 9,
      step: 1,
      hint: 'Stripes on the lit side of each cube.',
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 10,
      max: 90,
      step: 1,
      unit: '%',
      hint: 'How much of its room each stripe takes.',
      live: true,
    },
    {
      id: 'tops',
      label: 'Tops',
      min: 0,
      max: 2,
      step: 1,
      names: ['Open', 'Lined', 'Filled'],
      hint: 'What lies on the upper side of each cube.',
    },
    {
      id: 'gap',
      label: 'Joints',
      min: 0,
      max: 30,
      step: 1,
      unit: '%',
      hint: 'Paper left between the faces.',
      vary: 0.1,
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    return toPage(drawCubes(input, frame), input.box, input.unit, frame);
  },
};

type Side = 'top' | 'left' | 'right';

interface Column {
  time: number;
  pitch: number;
  level: number;
}

/**
 * Edges of cubes seen like this lie on a lattice of triangles, so what hides
 * what is settled triangle by triangle: columns are set from the back to the
 * front, and each takes the triangles it covers. Nothing hidden is ever drawn.
 */
function drawCubes(input: ArtInput, frame: Frame) {
  const { passage, reading, dial, inks, ink: inkOf } = input;
  const get = reader(input.params);
  const tops = Math.round(get('tops'));
  // A strip is half a cube wide. Its triangles are half an edge high.
  // A long band would take thousands of cubes too small to see, so there they stay larger.
  const room = Math.max(4, Math.floor((90 * frame.short) / frame.long));
  const strips = 2 * Math.min(Math.round(get('across')), room);
  const across = Math.max(4, Math.round((strips * frame.width) / frame.short / 2) * 2);
  const wide = frame.width / across;
  const edge = wide / Math.cos(Math.PI / 6);
  const halves = Math.floor((frame.height / edge) * 2);
  const slack = (frame.height - (halves * edge) / 2) / 2;
  // The tallest pile needs room above the ground that is furthest back.
  const most = Math.max(1, Math.min(Math.round(get('height')), Math.floor(halves / 2) - 3));
  const highest = Math.min(16, most);

  const blur = (wide * 2) / frame.long;
  const grid = passage.grid(256, 64, reading, blur * 0.35, ((wide * 2) / frame.short) * 0.3);

  const owner = new Int32Array(across * (halves + 2)).fill(-1);
  const sides: Side[] = Array.from({ length: owner.length }, () => 'top');
  const columns: Column[] = [];
  const take = (strip: number, half: number, column: number, side: Side) => {
    if (strip < 0 || strip >= across || half < 0 || half > halves) return;
    owner[strip * (halves + 2) + half] = column;
    sides[strip * (halves + 2) + half] = side;
  };
  // A column stands on a rhomb: two strips wide, and one edge deep. `half` is the top of its left corner's triangle.
  // Piles at the back may be lower than they are loud, or the sheet would begin with empty paper.
  const ground = Math.min(highest, 8);
  for (let half = ground; half + 2 <= halves; half++) {
    for (let strip = (half + 1) % 2; strip + 1 < across; strip += 2) {
      const x = (strip + 1) * wide;
      const y = (half - ground + 1) / Math.max(1, halves - ground);
      const [time, pitch] = frame.tall
        ? [clamp(y), clamp(x / frame.width)]
        : [clamp(x / frame.width), clamp(1 - y)];
      const level = grid.at(time, pitch);
      if (level <= dial('clear', time) / 100) continue;
      const tall = Math.min(
        highest,
        Math.max(1, Math.round(level * dial('height', time))),
        Math.floor(half / 2),
      );
      if (tall < 1) continue;
      const column = columns.push({ time, pitch, level }) - 1;
      const up = half - tall * 2;
      // The top is one triangle in each strip, then come the two walls.
      take(strip, up, column, 'top');
      take(strip + 1, up, column, 'top');
      for (let k = 1; k <= tall * 2; k++) {
        take(strip, up + k, column, 'left');
        take(strip + 1, up + k, column, 'right');
      }
    }
  }

  const shapes = perInk(() => new Shapes());
  const gap = (edge * get('gap')) / 100;
  const stripes = Math.round(get('stripes'));
  const at = (strip: number, half: number) => strip * (halves + 2) + half;
  const place = (points: number[]) => {
    for (let i = 1; i < points.length; i += 2) (points[i] as number) += slack;
    return points;
  };
  /** Triangles of a strip point left and right in turn. This one has its upright edge on the left. */
  const opens = (strip: number, half: number) => (strip + half) % 2 === 0;
  const h = edge / 2;

  for (let strip = 0; strip < across; strip++) {
    for (let half = 0; half <= halves; ) {
      const column = owner[at(strip, half)] as number;
      const side = sides[at(strip, half)] as Side;
      let end = half + 1;
      while (end <= halves && owner[at(strip, end)] === column && sides[at(strip, end)] === side) {
        end++;
      }
      if (column >= 0) {
        const mark = columns[column] as Column;
        const collector = shapes.of(inkOf(mark));
        const [x0, x1] = [strip * wide, (strip + 1) * wide];
        // Heights of the upright edges of the run, on both sides of the strip.
        const first = opens(strip, half);
        const last = opens(strip, end - 1);
        const [l0, r0] = first ? [half * h, (half + 1) * h] : [(half + 1) * h, half * h];
        const [l1, r1] = last ? [(end + 1) * h, end * h] : [end * h, (end + 1) * h];
        if (side === 'top') {
          // Seen whole, both halves are one face, which the left one draws.
          const joined = (other: number) =>
            other >= 0 && other < across && owner[at(other, half)] === column;
          if (tops > 0 && !(first && joined(strip - 1))) {
            const whole = !first && joined(strip + 1);
            const face = whole
              ? [x0, l0, x1, r0, x1 + wide, l0, x1, r1]
              : [x0, l0, x1, r0, x1, r1, x0, l1];
            const own = inkOf(mark);
            const other = inks.steps > 1 && !inks.ramp ? (own + 1) % inks.steps : own;
            const plain = inset(face, gap / 2);
            const parts =
              tops === 2 ? [plain] : lined(plain, stripes, dial('weight', mark.time) / 100);
            for (const part of parts) shapes.of(other).add(mark.time, place(part));
          }
        } else if (side === 'right') {
          collector.add(mark.time, place(inset([x0, l0, x1, r0, x1, r1, x0, l1], gap / 2)));
        } else {
          const room = wide / stripes;
          const share = dial('weight', mark.time) / 100;
          for (let s = 0; s < stripes; s++) {
            const [a, b] = [(s + 0.5 - share / 2) / stripes, (s + 0.5 + share / 2) / stripes];
            collector.add(
              mark.time,
              place([
                ...[x0 + a * room * stripes, lerp(l0, r0, a), x0 + b * room * stripes],
                ...[lerp(l0, r0, b), x0 + b * room * stripes, lerp(l1, r1, b)],
                ...[x0 + a * room * stripes, lerp(l1, r1, a)],
              ]),
            );
          }
        }
      }
      half = end;
    }
  }
  return shapes.layers();
}

/** An outline cut into stripes that run with its upper left edge. */
function lined(face: Outline, count: number, share: number): Outline[] {
  const [nx, ny] = [0.5, Math.cos(Math.PI / 6)];
  const [low, high] = extent(face, nx, ny);
  const room = (high - low) / count;
  return Array.from({ length: count }, (_, i) => {
    const middle = low + (i + 0.5) * room;
    const under = cutAway(face, nx, ny, middle + (room * share) / 2);
    return cutAway(under, -nx, -ny, -(middle - (room * share) / 2));
  });
}
