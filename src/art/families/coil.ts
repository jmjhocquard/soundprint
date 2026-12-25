import { Dots, type Layer, Lines, perInk, Shapes } from '../geometry.ts';
import { loudParts } from '../levels.ts';
import { type ArtInput, type Family, reader } from '../types.ts';

const TAU = Math.PI * 2;

/** Time folded up in separate marks. */
export const coil: Family = {
  id: 'coil',
  name: 'Coil',
  hint: 'Time folded up to fill the sheet. Each mark is a moment, as large as it is loud.',
  forms: [
    {
      id: 'beads',
      name: 'Beads',
      hint: 'Beads pushed together on one long string, large where it is loud. Where little changes they are hollow.',
      marks: ['mark.size', 'mark.density', 'mark.opacity'],
      start: {
        params: { lanes: 5, least: 8, fill: 96, open: 45 },
        reading: { floor: 0, contrast: 1.8 },
      },
    },
    {
      id: 'maze',
      name: 'Maze',
      hint: 'The sound walks round the frame to its middle, as wide as it is loud.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { marks: 330, turns: 7, least: 6, fill: 88, gap: 0 },
        reading: { floor: 0, contrast: 1.3 },
      },
    },
  ],
  params: [
    {
      id: 'marks',
      label: 'Moments',
      min: 60,
      max: 1200,
      step: 1,
      hint: 'How many marks.',
      forms: ['maze'],
    },
    {
      id: 'lanes',
      label: 'Lanes',
      min: 3,
      max: 16,
      step: 1,
      hint: 'How often the string crosses the sheet. Few lanes make large beads.',
      forms: ['beads'],
    },
    {
      id: 'turns',
      label: 'Turns',
      min: 3,
      max: 24,
      step: 1,
      hint: 'How often it goes round.',
      forms: ['maze'],
    },
    {
      id: 'least',
      label: 'Smallest',
      min: 2,
      max: 60,
      step: 1,
      unit: '%',
      hint: 'Size of the quietest mark beside the loudest.',
      vary: 0.1,
    },
    {
      id: 'fill',
      label: 'Fill',
      min: 65,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much of its lane the loudest mark fills.',
      live: true,
      vary: 0.1,
    },
    {
      id: 'gap',
      label: 'Paper',
      min: 0,
      max: 60,
      step: 1,
      unit: '%',
      hint: 'Paper left between one mark and the next.',
      forms: ['maze'],
      live: ['maze'],
    },
    {
      id: 'open',
      label: 'Open beads',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How many beads are hollow, from the moments with the least change up.',
      forms: ['beads'],
      vary: 0.2,
    },
  ],
  draw(input) {
    const { passage, box, form, ink: inkOf, dial, reading, unit } = input;
    if (passage.silent) return [];
    const get = reader(input.params);
    if (form === 'beads') return string(input);

    const count = Math.round(get('marks'));
    const loud = loudParts(passage, count, reading);
    const tone = passage.track(passage.map.centroid, count);
    const least = get('least') / 100;
    const sizeOf = (i: number) => least + (1 - least) * (loud[i] as number);
    const inkAt = (i: number) =>
      inkOf({ time: (i + 0.5) / count, pitch: tone[i] as number, level: loud[i] as number });

    const turns = Math.round(get('turns'));
    const lane = Math.min(box.width, box.height) / (turns * 2);
    // The middle of the lane, from corner to corner, until no room is left.
    const corners: [number, number][] = [];
    let [left, top] = [box.x + lane / 2, box.y + lane / 2];
    let [right, bottom] = [box.x + box.width - lane / 2, box.y + box.height - lane / 2];
    corners.push([left, top]);
    const room = lane * 0.999;
    for (let side = 0; ; side = (side + 1) % 4) {
      if (side === 0) corners.push([right, top]);
      else if (side === 1) corners.push([right, bottom]);
      else if (side === 2) corners.push([left, bottom]);
      else corners.push([left, top]);
      if (side === 0) top += lane;
      else if (side === 1) right -= lane;
      else if (side === 2) bottom -= lane;
      else left += lane;
      if (
        (side % 2 === 0 && bottom - top < room - lane) ||
        (side % 2 === 1 && right - left < room - lane)
      )
        break;
      if (corners.length > 200) break;
    }
    const at: number[] = [0];
    for (let i = 1; i < corners.length; i++) {
      const [a, b] = [corners[i - 1] as [number, number], corners[i] as [number, number]];
      at.push((at[i - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const total = at.at(-1) as number;
    const shapes = perInk(() => new Shapes());
    const way = (i: number): [number, number] => {
      const [a, b] = [corners[i] as [number, number], corners[i + 1] as [number, number]];
      const long = (at[i + 1] as number) - (at[i] as number) || 1;
      return [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    };
    // Corners that fall on the end of a mark may not depend on rounding.
    const near = total * 1e-7;
    let leg = 0;
    for (let i = 0; i < count; i++) {
      const time = (i + 0.5) / count;
      const paper = (dial('gap', time) / 100) * (total / count);
      const from = (i / count) * total + paper / 2;
      // Marks that touch overlap a little, or a hair of paper shows between them.
      const to = Math.min(
        total,
        ((i + 1) / count) * total - paper / 2 + (paper > 0 ? 0 : 0.3 * unit),
      );
      // The outer edge runs straight on. Only the inner one follows the sound.
      const wide = lane * (dial('fill', time) / 100) * sizeOf(i);
      const outside = lane * 0.46;
      const inside = wide - outside;
      while (leg < corners.length - 2 && (at[leg + 1] as number) <= from + near) leg++;
      const one: number[] = [];
      const other: number[] = [];
      const put = (x: number, y: number, nx: number, ny: number) => {
        one.push(x + nx * inside, y + ny * inside);
        other.push(x - nx * outside, y - ny * outside);
      };
      let l = leg;
      const on = (s: number, k: number) => {
        const [dx, dy] = way(k);
        const c = corners[k] as [number, number];
        const rest = s - (at[k] as number);
        put(c[0] + dx * rest, c[1] + dy * rest, -dy, dx);
      };
      on(from, l);
      // Round a corner both edges meet where they would on their own.
      while (l < corners.length - 2 && (at[l + 1] as number) < to - near) {
        const [ax, ay] = way(l);
        const [bx, by] = way(l + 1);
        const c = corners[l + 1] as [number, number];
        put(c[0], c[1], -ay - by, ax + bx);
        l++;
      }
      on(to, l);
      const outline = [...one];
      for (let p = other.length - 2; p >= 0; p -= 2) {
        outline.push(other[p] as number, other[p + 1] as number);
      }
      shapes.of(inkAt(i)).add(time, outline);
    }
    return shapes.layers();
  },
};

/** A bead: how large it is beside its lane, and where it hangs. */
interface Bead {
  size: number;
  x: number;
  y: number;
}

/**
 * Beads pushed together on a string that swings from side to side. A quiet
 * stretch is a run of small beads and takes little string, so the number of
 * beads is chosen to fill the sheet.
 */
function string({ passage, box, params, ink: inkOf, dial, reading, unit }: ArtInput): Layer[] {
  const get = reader(params);
  const rows = Math.max(
    1,
    Math.round((box.height / Math.sqrt(box.width * box.height)) * get('lanes')),
  );
  const lane = Math.min(box.height / rows, box.width / 2);
  const top = (box.height - lane * rows) / 2 + lane / 2;
  const straight = box.width - 2 * lane;
  const bend = (Math.PI * lane) / 2;
  const total = rows * straight + (rows - 1) * bend + lane;
  /** The string starts and ends half a lane from the side. */
  const at = (s: number): [number, number] => {
    const from = s - lane / 2;
    const row = Math.max(0, Math.min(rows - 1, Math.floor(from / (straight + bend))));
    const rest = from - row * (straight + bend);
    const way = row % 2 ? -1 : 1;
    const y = top + row * lane;
    const mirrored = (x: number) => box.x + (way > 0 ? x : box.width - x);
    if (rest <= straight || row === rows - 1) return [mirrored(lane + rest), box.y + y];
    const turn = (rest - straight) / (lane / 2);
    return [
      mirrored(lane + straight + (Math.sin(turn) * lane) / 2),
      box.y + y + ((1 - Math.cos(turn)) * lane) / 2,
    ];
  };

  const least = get('least') / 100;
  const fine = lane / 60;
  /** Hangs `count` beads, each as near to the last ones as they allow. */
  const hang = (count: number): { beads: Bead[]; end: number; loud: Float32Array } => {
    const loud = loudParts(passage, count, reading);
    const beads: Bead[] = [];
    let s = 0;
    for (let i = 0; i < count; i++) {
      const size = least + (1 - least) * (loud[i] as number);
      const radius = (size * lane) / 2;
      if (i === 0) s = radius;
      else s += Math.max(fine, ((beads[i - 1] as Bead).size * lane) / 2 + radius - 4 * fine);
      let [x, y] = at(s);
      for (let near = i - 1; near >= 0; near--) {
        const other = beads[near] as Bead;
        const apart = (other.size * lane) / 2 + radius;
        while (Math.hypot(other.x - x, other.y - y) < apart * (1 - 1e-6) && s < total * 2) {
          s += Math.max(fine / 8, (apart - Math.hypot(other.x - x, other.y - y)) / 2);
          [x, y] = at(s);
        }
        // Further back, no bead of this lane or the one above can touch.
        if (i - near > 3 && Math.hypot(other.x - x, other.y - y) > lane * 1.5) break;
      }
      beads.push({ size, x, y });
      if (s > total * 1.02) return { beads, end: Infinity, loud };
      if (i === count - 1) return { beads, end: s + radius, loud };
    }
    return { beads, end: 0, loud };
  };
  // As many beads as the string holds.
  let [low, high] = [1, 1600];
  while (high - low > Math.max(1, low * 0.012)) {
    const middle = Math.floor((low + high) / 2);
    if (hang(middle).end <= total) low = middle;
    else high = middle;
  }
  const { beads, loud } = hang(low);
  const count = beads.length;

  const tone = passage.track(passage.map.centroid, count);
  const flux = passage.track(passage.map.flux, count);
  const open = get('open') / 100;
  // From the bead with the least change to the one with the most.
  const rank = new Float32Array(count);
  [...flux.keys()]
    .sort((a, b) => (flux[a] as number) - (flux[b] as number) || a - b)
    .forEach((bead, place) => {
      rank[bead] = (place + 0.5) / count;
    });
  const dots = perInk(() => new Dots());
  const rings = perInk(() => new Lines());
  beads.forEach(({ size, x, y }, i) => {
    const time = (i + 0.5) / count;
    const ink = inkOf({ time, pitch: tone[i] as number, level: loud[i] as number });
    const radius = ((size * lane) / 2) * (dial('fill', time) / 100);
    const still = 1 - (rank[i] as number) / Math.max(1e-6, open);
    // The hole grows with stillness. In the smallest beads there is no room for one.
    const line = radius * (1 - (0.3 + 0.56 * still));
    if (still <= 0 || line < 0.5 * unit) {
      dots.of(ink).add(time, x, y, radius);
      return;
    }
    const ring = rings.of(ink).begin(line, time);
    const corners = 24;
    // The curve runs through the middles of the sides, so its corners lie a little outside.
    const reach = (radius - line / 2) / Math.cos(Math.PI / corners) ** 0.5;
    for (let c = 0; c < corners; c++) {
      const a = (c / corners) * TAU;
      ring.to(x + reach * Math.cos(a), y + reach * Math.sin(a));
    }
  });
  return [...rings.layers({ smooth: true, closed: true }), ...dots.layers()];
}
