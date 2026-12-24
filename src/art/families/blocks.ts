import { STEPS } from '../features.ts';
import { perInk, Shapes } from '../geometry.ts';
import { loudParts } from '../levels.ts';
import type { Passage } from '../passage.ts';
import { areaOf, cutAway, extent, type Outline } from '../polygon.ts';
import { type Family, reader } from '../types.ts';

const KINDS = 12;

interface Part {
  from: number;
  to: number;
  /** Where it changes most, and by how much. */
  cut: number;
  change: number;
}

/**
 * Cuts the passage where it changes most, then the pieces, and so on (binary
 * segmentation). Begins with one tree, or with several for equal parts. The
 * first cut keeps `margin`, a share of its tree, away from both ends.
 */
function sectionTree(passage: Passage, areas: number, trees: number, margin: number) {
  const grid = passage.grid(STEPS, KINDS, { floor: 0, contrast: 1 });
  const sums = new Float64Array((STEPS + 1) * KINDS);
  for (let i = 0; i < STEPS; i++) {
    for (let k = 0; k < KINDS; k++) {
      sums[(i + 1) * KINDS + k] =
        (sums[i * KINDS + k] as number) + (grid.values[k * STEPS + i] as number);
    }
  }
  const mean = (a: number, b: number, k: number) =>
    ((sums[b * KINDS + k] as number) - (sums[a * KINDS + k] as number)) / (b - a);
  const shortest = Math.max(4, Math.floor(STEPS / (areas * 5)));
  const look = (from: number, to: number, margin = shortest): Part => {
    let [cut, change] = [-1, 0];
    for (let c = from + margin; c <= to - margin; c++) {
      let gap = 0;
      for (let k = 0; k < KINDS; k++) gap += (mean(from, c, k) - mean(c, to, k)) ** 2;
      const gain = (gap * (c - from) * (to - c)) / (to - from);
      if (gain > change + 1e-9) [cut, change] = [c, gain];
    }
    return { from, to, cut, change };
  };
  interface Node extends Part {
    left?: Node;
    right?: Node;
  }
  const roots: Node[] = Array.from({ length: trees }, (_, i) =>
    look(
      Math.round((i / trees) * STEPS),
      Math.round(((i + 1) / trees) * STEPS),
      Math.max(shortest, Math.floor((STEPS / trees) * margin)),
    ),
  );
  const leaves = [...roots];
  while (leaves.length < areas) {
    let most = -1;
    for (let i = 0; i < leaves.length; i++) {
      if ((leaves[i] as Node).cut < 0) continue;
      if (most < 0 || (leaves[i] as Node).change > (leaves[most] as Node).change + 1e-9) most = i;
    }
    if (most < 0) break;
    const node = leaves[most] as Node;
    node.left = look(node.from, node.cut);
    node.right = look(node.cut, node.to);
    leaves.splice(most, 1, node.left, node.right);
  }
  /** How far apart the registers are on both sides of a cut, 0 to 1. */
  const differ = ({ from, to, cut }: Part) => {
    let sum = 0;
    for (let k = 0; k < KINDS; k++) sum += (mean(from, cut, k) - mean(cut, to, k)) ** 2;
    return Math.sqrt(sum / KINDS);
  };
  return { roots, leaves, differ };
}

/** A plan of the piece: areas as large as their part is long. */
export const blocks: Family = {
  id: 'blocks',
  name: 'Plan',
  hint: 'The music cut where it changes most, again and again. Each area is as large as its part is long.',
  forms: [
    {
      id: 'plan',
      name: 'Plan',
      hint: 'The whole frame divided. Loud parts are solid, softer ones striped, quiet ones bare.',
      marks: ['mark.opacity'],
      start: {
        params: { areas: 26, tilt: 0, gap: 5, solid: 34, bare: 20, stripes: 16, fill: 50 },
        reading: { floor: 0, contrast: 1 },
      },
    },
    {
      id: 'halves',
      name: 'Halves',
      hint: 'A disc cut where the middle of the music changes most. The more the halves differ, the further they slide apart.',
      marks: ['mark.opacity'],
      start: {
        params: { areas: 20, tilt: 24, gap: 5, solid: 46, bare: 8, stripes: 12, fill: 50 },
        reading: { floor: 0, contrast: 1 },
      },
    },
  ],
  params: [
    { id: 'areas', label: 'Areas', min: 4, max: 160, step: 1, hint: 'How often the music is cut.' },
    {
      id: 'tilt',
      label: 'Tilt',
      min: -45,
      max: 45,
      step: 1,
      unit: '°',
      hint: 'Turns the cuts, not the frame.',
      vary: 0.2,
    },
    {
      id: 'gap',
      label: 'Paper',
      min: 0,
      max: 30,
      step: 0.5,
      hint: 'Paper between the areas.',
      live: true,
    },
    {
      id: 'solid',
      label: 'Solid',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How many of the loudest parts are filled.',
      vary: 0.1,
    },
    {
      id: 'bare',
      label: 'Bare',
      min: 0,
      max: 70,
      step: 1,
      unit: '%',
      hint: 'How many of the quietest parts stay paper.',
      vary: 0.1,
    },
    {
      id: 'stripes',
      label: 'Stripes',
      min: 6,
      max: 60,
      step: 1,
      hint: 'Distance between stripes. Bright sound makes them finer.',
      live: true,
    },
    {
      id: 'fill',
      label: 'Stripe weight',
      min: 5,
      max: 95,
      step: 1,
      unit: '%',
      hint: 'Ink against paper in the striped areas.',
      live: true,
    },
  ],
  draw(input) {
    const { passage, box, form, ink: inkOf, dial, reading, unit } = input;
    if (passage.silent) return [];
    const get = reader(input.params);
    // A long frame has room for several discs, one after the other.
    const [long, short] = [Math.max(box.width, box.height), Math.min(box.width, box.height)];
    const discs = form === 'halves' ? Math.max(1, Math.floor(long / short + 0.15)) : 0;
    const { roots, leaves, differ } = sectionTree(
      passage,
      Math.round(get('areas')),
      Math.max(1, discs),
      discs ? 0.25 : 0,
    );
    const loud = loudParts(passage, STEPS, reading);
    const tone = passage.track(passage.map.centroid, STEPS);
    const mean = (track: Float32Array, { from, to }: Part) => {
      let sum = 0;
      for (let i = from; i < to; i++) sum += track[i] as number;
      return sum / (to - from);
    };
    const angle = (get('tilt') * Math.PI) / 180;
    const axes: [number, number][] = [
      [Math.cos(angle), Math.sin(angle)],
      [-Math.sin(angle), Math.cos(angle)],
    ];

    /** Cuts straight across the longer way, so that both sides get their share of the area. */
    const split = (shape: Outline, share: number, axis?: number) => {
      const spans = axes.map(([nx, ny]) => {
        const [a, b] = extent(shape, nx, ny);
        return { nx, ny, a, b };
      });
      const [one, two] = spans as [(typeof spans)[0], (typeof spans)[0]];
      const longer = one.b - one.a >= (two.b - two.a) * 1.0001 ? 0 : 1;
      const { nx, ny, a, b } = (axis ?? longer) === 0 ? one : two;
      const area = areaOf(shape);
      let [low, high] = [a, b];
      for (let i = 0; i < 40; i++) {
        const at = (low + high) / 2;
        if (areaOf(cutAway(shape, nx, ny, at)) < area * share) low = at;
        else high = at;
      }
      const at = (low + high) / 2;
      return [cutAway(shape, nx, ny, at), cutAway(shape, -nx, -ny, -at)] as const;
    };
    const areas = new Map<unknown, Outline>();
    const place = (node: (typeof roots)[0], shape: Outline) => {
      if (!node.left || !node.right) {
        areas.set(node, shape);
        return;
      }
      const [a, b] = split(shape, (node.cut - node.from) / (node.to - node.from));
      place(node.left, a);
      place(node.right, b);
    };
    const { x, y, width, height } = box;
    roots.forEach((root, tree) => {
      if (!discs) {
        place(root, [x, y, x + width, y, x + width, y + height, x, y + height]);
        return;
      }
      // One disc in its part of the frame, at first with a radius of one.
      const ring = Array.from({ length: 180 }, (_, i) => (i / 180) * Math.PI * 2);
      let halves: Outline[] = [ring.flatMap((a) => [Math.cos(a), Math.sin(a)])];
      if (root.left && root.right) {
        // The cut runs along the longer side, where there is room to slide.
        const axis = height >= width ? 0 : 1;
        const [nx, ny] = axes[axis] as [number, number];
        const share = (root.cut - root.from) / (root.to - root.from);
        const slide = 0.3 + 2.4 * Math.min(0.5, differ(root));
        halves = split(halves[0] as Outline, share, axis).map((half, i) =>
          half.map((v, p) => v + (p % 2 ? nx : -ny) * slide * (i ? 0.5 : -0.5)),
        );
      }
      const all = halves.flat();
      const [left, right] = extent(all, 1, 0);
      const [top, bottom] = extent(all, 0, 1);
      const [w, h] = width > height ? [width / discs, height] : [width, height / discs];
      const r = Math.min(w / (right - left), h / (bottom - top));
      const cx = x + (width > height ? (tree + 0.5) * w : w / 2) - (r * (left + right)) / 2;
      const cy = y + (width > height ? h / 2 : (tree + 0.5) * h) - (r * (top + bottom)) / 2;
      const laid = halves.map((half) => half.map((v, p) => v * r + (p % 2 ? cy : cx)));
      if (root.left && root.right) {
        place(root.left, laid[0] as Outline);
        place(root.right, laid[1] as Outline);
      } else place(root, laid[0] as Outline);
    });

    const levels = leaves.map((leaf) => mean(loud, leaf));
    const order = levels
      .map((_, i) => i)
      .sort((a, b) => (levels[a] as number) - (levels[b] as number) || a - b);
    const rank = new Map(order.map((leaf, i) => [leaf, (i + 0.5) / leaves.length]));
    const solid = 1 - get('solid') / 100;
    const bare = get('bare') / 100;
    const shapes = perInk(() => new Shapes());

    leaves.forEach((leaf, i) => {
      let shape = areas.get(leaf) as Outline;
      const time = (leaf.from + leaf.to) / 2 / STEPS;
      const gap = (dial('gap', time) * unit) / 2;
      // Half the paper on each side of every edge.
      const count = shape.length / 2;
      const sign = turning(shape);
      const whole = shape;
      for (let p = 0; p < count && gap > 0; p++) {
        const q = (p + 1) % count;
        const [ax, ay] = [whole[p * 2] as number, whole[p * 2 + 1] as number];
        const [bx, by] = [whole[q * 2] as number, whole[q * 2 + 1] as number];
        const long = Math.hypot(bx - ax, by - ay);
        if (long < 1e-6) continue;
        const [nx, ny] = [((by - ay) / long) * sign, (-(bx - ax) / long) * sign];
        shape = cutAway(shape, nx, ny, nx * ax + ny * ay - gap);
      }
      if (shape.length < 6) return;
      const place = rank.get(i) as number;
      if (place < bare) return;
      const level = levels[i] as number;
      const pitch = mean(tone, leaf);
      const ink = inkOf({ time, pitch, level });
      if (place > solid) {
        shapes.of(ink).add(time, shape);
        return;
      }
      const spans = axes.map(([nx, ny]) => extent(shape, nx, ny)) as [number, number][];
      const wide = (spans[0]?.[1] as number) - (spans[0]?.[0] as number);
      const high = (spans[1]?.[1] as number) - (spans[1]?.[0] as number);
      const axis = wide > high ? 0 : 1;
      const [nx, ny] = axes[axis] as [number, number];
      const [from, to] = spans[axis] as [number, number];
      const lines = Math.max(
        2,
        Math.round((to - from) / (dial('stripes', time) * unit * (1.5 - pitch))),
      );
      for (let s = 0; s < lines; s++) {
        const t = (leaf.from + ((s + 0.5) / lines) * (leaf.to - leaf.from)) / STEPS;
        const heavy = dial('fill', t) / 100;
        const at = from + ((s + 0.5) / lines) * (to - from);
        const half = (((to - from) / lines) * heavy) / 2;
        const strip = cutAway(cutAway(shape, nx, ny, at + half), -nx, -ny, -(at - half));
        shapes.of(ink).add(t, strip);
      }
    });
    return shapes.layers();
  },
};

/** 1 where the corners run clockwise on the sheet, or -1. */
function turning(points: Outline): number {
  let twice = 0;
  for (let i = 0; i < points.length; i += 2) {
    const j = (i + 2) % points.length;
    twice +=
      (points[i] as number) * (points[j + 1] as number) -
      (points[j] as number) * (points[i + 1] as number);
  }
  return twice >= 0 ? 1 : -1;
}
