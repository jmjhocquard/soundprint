import { createRandom } from '../audio/random.ts';
import type { Box, DotLayer, Layer, LineLayer, ShapeLayer } from './geometry.ts';

/**
 * What sound can change about marks that are already drawn, whatever family
 * drew them. A form lists the ones that suit it.
 */
export const MARK_TARGETS = {
  'mark.weight': { name: 'Weight', min: 0, max: 3, unit: '×', hint: 'Thickness of each line.' },
  'mark.size': { name: 'Size', min: 0, max: 3, unit: '×', hint: 'Size of each mark.' },
  'mark.turn': { name: 'Turn', min: -180, max: 180, unit: '°', hint: 'Turns each mark in place.' },
  'mark.across': {
    name: 'Shift across',
    min: -25,
    max: 25,
    unit: '%',
    hint: 'Moves marks sideways.',
  },
  'mark.down': {
    name: 'Shift down',
    min: -25,
    max: 25,
    unit: '%',
    hint: 'Moves marks up or down.',
  },
  'mark.density': {
    name: 'Density',
    min: 0,
    max: 1,
    unit: '×',
    hint: 'How many of the marks print at all.',
  },
  'mark.opacity': { name: 'Opacity', min: 0, max: 1, unit: '×', hint: 'How solid marks print.' },
} as const;

export type MarkTarget = keyof typeof MARK_TARGETS;
export const isMarkTarget = (id: string): id is MarkTarget => Object.hasOwn(MARK_TARGETS, id);

/** Opacity is cut into this many steps, so an artwork stays a short list of flat layers. */
const ALPHAS = 12;

type Dial = (time: number) => number;

/** Changes finished marks by the time each one sounds. */
export function steerMarks(
  layers: readonly Layer[],
  dials: ReadonlyMap<MarkTarget, Dial>,
  box: Box,
  seed: number,
): Layer[] {
  if (dials.size === 0) return [...layers];
  const short = Math.min(box.width, box.height);
  const read = (id: MarkTarget, fallback: number) => {
    const dial = dials.get(id);
    if (!dial) return () => fallback;
    const { min, max } = MARK_TARGETS[id];
    return (time: number) => min + dial(time) * (max - min);
  };
  const weight = read('mark.weight', 1);
  const size = read('mark.size', 1);
  const turn = read('mark.turn', 0);
  const across = read('mark.across', 0);
  const down = read('mark.down', 0);
  const density = read('mark.density', 1);
  const opacity = read('mark.opacity', 1);
  const random = createRandom(seed ^ 0x51ab);

  return layers.flatMap((layer) => {
    /** Marks that print, gathered by how solid they are. */
    const steps = new Map<number, number[]>();
    for (let i = 0; i < layer.times.length; i++) {
      const time = layer.times[i] as number;
      // Always drawn from the generator, so one mark more or less does not reshuffle the rest.
      const lot = random();
      if (lot >= density(time) || size(time) <= 0) continue;
      if (layer.kind === 'lines' && weight(time) <= 0) continue;
      const alpha = Math.round(opacity(time) * ALPHAS);
      if (alpha <= 0) continue;
      const step = steps.get(alpha);
      if (step) step.push(i);
      else steps.set(alpha, [i]);
    }
    return [...steps.entries()]
      .sort(([a], [b]) => a - b)
      .map(([alpha, marks]) => {
        const picked = pick(layer, marks);
        change(picked, { weight, size, turn, across, down }, short);
        const solid = (alpha / ALPHAS) * (layer.alpha ?? 1);
        return solid < 1 ? { ...picked, alpha: solid } : picked;
      });
  });
}

/** A copy of a layer with only some of its marks. */
export function pick(layer: Layer, marks: readonly number[]): Layer {
  const times = Float32Array.from(marks, (i) => layer.times[i] as number);
  if (layer.kind === 'dots') {
    const points = new Float32Array(marks.length * 2);
    marks.forEach((from, to) => {
      points.set(layer.points.subarray(from * 2, from * 2 + 2), to * 2);
    });
    const radii = Float32Array.from(marks, (i) => layer.radii[i] as number);
    return { ...layer, points, radii, times } satisfies DotLayer;
  }
  const starts = new Uint32Array(marks.length + 1);
  marks.forEach((from, to) => {
    const count = (layer.starts[from + 1] as number) - (layer.starts[from] as number);
    starts[to + 1] = (starts[to] as number) + count;
  });
  const points = new Float32Array((starts.at(-1) as number) * 2);
  marks.forEach((from, to) => {
    const [a, b] = [layer.starts[from] as number, layer.starts[from + 1] as number];
    points.set(layer.points.subarray(a * 2, b * 2), (starts[to] as number) * 2);
  });
  if (layer.kind === 'shapes') return { ...layer, points, starts, times } satisfies ShapeLayer;
  const widths = Float32Array.from(marks, (i) => layer.widths[i] as number);
  return { ...layer, points, starts, widths, times } satisfies LineLayer;
}

function change(
  layer: Layer,
  dials: Record<'weight' | 'size' | 'turn' | 'across' | 'down', Dial>,
  short: number,
): void {
  const { points, times } = layer;
  times.forEach((time, i) => {
    const [size, angle] = [dials.size(time), (dials.turn(time) * Math.PI) / 180];
    const [dx, dy] = [(dials.across(time) / 100) * short, (dials.down(time) / 100) * short];
    if (layer.kind === 'dots') {
      (layer.radii[i] as number) *= size;
      (points[i * 2] as number) += dx;
      (points[i * 2 + 1] as number) += dy;
      return;
    }
    if (layer.kind === 'lines') (layer.widths[i] as number) *= dials.weight(time);
    if (size === 1 && angle === 0 && dx === 0 && dy === 0) return;
    const [from, to] = [layer.starts[i] as number, layer.starts[i + 1] as number];
    let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let p = from; p < to; p++) {
      const [x, y] = [points[p * 2] as number, points[p * 2 + 1] as number];
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    const [mx, my] = [(left + right) / 2, (top + bottom) / 2];
    const [cos, sin] = [Math.cos(angle) * size, Math.sin(angle) * size];
    for (let p = from; p < to; p++) {
      const [x, y] = [(points[p * 2] as number) - mx, (points[p * 2 + 1] as number) - my];
      points[p * 2] = mx + dx + x * cos - y * sin;
      points[p * 2 + 1] = my + dy + x * sin + y * cos;
    }
  });
}
