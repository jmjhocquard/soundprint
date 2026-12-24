import { Dots, Lines, perInk, Shapes } from '../geometry.ts';
import { loudParts } from '../levels.ts';
import { type Family, reader } from '../types.ts';

const TAU = Math.PI * 2;

/** Time wound up in separate marks. */
export const coil: Family = {
  id: 'coil',
  name: 'Coil',
  hint: 'Time wound inwards as separate marks. Each is a moment, as large as it is loud.',
  forms: [
    {
      id: 'beads',
      name: 'Beads',
      hint: 'A string of touching beads. Moments that hold without a new attack stay open.',
      marks: ['mark.size', 'mark.density', 'mark.opacity'],
      start: {
        params: { marks: 300, least: 6, fill: 92, hole: 14, turn: 0, size: 100, open: 45 },
        reading: { floor: 0, contrast: 2.2 },
      },
    },
    {
      id: 'maze',
      name: 'Maze',
      hint: 'The sound walks round the frame to its middle, as wide as it is loud.',
      marks: ['mark.opacity'],
      start: {
        params: { marks: 330, turns: 7, least: 6, fill: 88, gap: 0 },
        reading: { floor: 0, contrast: 1.3 },
      },
    },
  ],
  params: [
    { id: 'marks', label: 'Moments', min: 60, max: 1200, step: 1, hint: 'How many marks.' },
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
      min: 20,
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
      max: 80,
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
      hint: 'How many of the moments with the least change are drawn as rings.',
      forms: ['beads'],
      vary: 0.2,
    },
    {
      id: 'hole',
      label: 'Centre',
      min: 0,
      max: 70,
      step: 1,
      unit: '%',
      hint: 'Open space in the middle.',
      forms: ['beads'],
    },
    {
      id: 'turn',
      label: 'Rotation',
      min: -180,
      max: 180,
      step: 1,
      unit: '°',
      hint: 'Where time starts.',
      vary: 0.5,
      forms: ['beads'],
    },
    {
      id: 'size',
      label: 'Size',
      min: 40,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Size of the whole coil.',
      vary: 0.05,
      forms: ['beads'],
    },
  ],
  draw(input) {
    const { passage, box, form, ink: inkOf, dial, reading, unit } = input;
    if (passage.silent) return [];
    const get = reader(input.params);
    const count = Math.round(get('marks'));
    const loud = loudParts(passage, count, reading);
    const tone = passage.track(passage.map.centroid, count);
    const least = get('least') / 100;
    const sizeOf = (i: number) => least + (1 - least) * (loud[i] as number);
    const inkAt = (i: number) =>
      inkOf({ time: (i + 0.5) / count, pitch: tone[i] as number, level: loud[i] as number });

    if (form === 'beads') {
      // A long frame has room for several coils, one after the other.
      const [long, short] = [Math.max(box.width, box.height), Math.min(box.width, box.height)];
      const coils = Math.max(1, Math.floor(long / short + 0.15));
      const outer = (short / 2) * (get('size') / 100);
      const hole = outer * (get('hole') / 100);
      const start = -Math.PI / 2 + (get('turn') / 180) * Math.PI;
      const coilOf = (i: number) => Math.floor((i * coils) / count);
      const sums = new Float64Array(coils);
      for (let i = 0; i < count; i++) (sums[coilOf(i)] as number) += sizeOf(i);
      const most = Math.max(...sums);
      // Beads touch, so their widths add up to the length of the spiral. That
      // length is the area of the disc over the distance between its turns.
      let lane = Math.sqrt((Math.PI * (outer ** 2 - hole ** 2)) / most);
      const first = () => outer - lane / 2;
      for (let pass = 0; pass < 4; pass++) {
        const area = first() ** 2 - (hole + lane / 2) ** 2;
        lane = Math.sqrt((Math.PI * Math.max(outer ** 2 * 0.05, area)) / most);
      }
      const flux = passage.track(passage.map.flux, count);
      const order = Float32Array.from(flux).sort();
      const limit = order[Math.min(count - 1, Math.floor((get('open') / 100) * count))] as number;
      const dots = perInk(() => new Dots());
      const rings = perInk(() => new Lines());
      let angle = start;
      let r = first();
      let before = 0;
      for (let i = 0; i < count; i++) {
        const time = (i + 0.5) / count;
        const own = coilOf(i);
        const along = ((own + 0.5) / coils) * long;
        const [cx, cy] =
          box.width > box.height
            ? [box.x + along, box.y + box.height / 2]
            : [box.x + box.width / 2, box.y + along];
        const begins = i === 0 || coilOf(i - 1) !== own;
        if (begins) [angle, r] = [start, first()];
        const wide = sizeOf(i) * lane;
        const walk = begins ? 0 : (before + wide) / 2;
        angle += walk / Math.max(r, lane / 2);
        r -= (lane * (walk / Math.max(r, lane / 2))) / TAU;
        before = wide;
        const radius = (wide / 2) * (dial('fill', time) / 100);
        const [x, y] = [
          cx + Math.max(0, r) * Math.cos(angle),
          cy + Math.max(0, r) * Math.sin(angle),
        ];
        const line = Math.min(radius * 0.5, Math.max(0.7 * unit, radius * 0.16));
        if (get('open') >= 100 || (flux[i] as number) < limit) {
          const ring = rings.of(inkAt(i)).begin(line, time);
          const corners = 20;
          for (let c = 0; c < corners; c++) {
            const a = (c / corners) * TAU;
            const at = (radius - line / 2) / Math.cos(Math.PI / corners) ** 0.5;
            ring.to(x + at * Math.cos(a), y + at * Math.sin(a));
          }
        } else dots.of(inkAt(i)).add(time, x, y, radius);
      }
      return [...rings.layers({ smooth: true, closed: true }), ...dots.layers()];
    }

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
