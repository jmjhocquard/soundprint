import type { Layer, LineLayer } from '../art/geometry.ts';

/** The few moves every output understands. */
export interface Pen {
  move(x: number, y: number): void;
  line(x: number, y: number): void;
  curve(cx: number, cy: number, x: number, y: number): void;
  circle(x: number, y: number, radius: number): void;
  close(): void;
}

/** Draws one mark. Preview, PNG, SVG and PDF all come through here. */
export function traceMark(layer: Layer, index: number, pen: Pen): void {
  if (layer.kind === 'dots') {
    const x = layer.points[index * 2] as number;
    const y = layer.points[index * 2 + 1] as number;
    pen.circle(x, y, layer.radii[index] as number);
    return;
  }
  const { points, starts, smooth } = layer;
  const closed = layer.kind === 'shapes' || layer.closed;
  const first = starts[index] as number;
  const count = (starts[index + 1] as number) - first;
  const x = (i: number) => points[(first + (i % count)) * 2] as number;
  const y = (i: number) => points[(first + (i % count)) * 2 + 1] as number;

  if (!smooth || count < 3) {
    pen.move(x(0), y(0));
    for (let i = 1; i < count; i++) pen.line(x(i), y(i));
    if (closed) pen.close();
    return;
  }
  if (closed) {
    pen.move((x(count - 1) + x(0)) / 2, (y(count - 1) + y(0)) / 2);
    for (let i = 0; i < count; i++) {
      pen.curve(x(i), y(i), (x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2);
    }
    pen.close();
    return;
  }
  pen.move(x(0), y(0));
  for (let i = 1; i < count - 1; i++) {
    const last = i === count - 2;
    pen.curve(
      x(i),
      y(i),
      last ? x(i + 1) : (x(i) + x(i + 1)) / 2,
      last ? y(i + 1) : (y(i) + y(i + 1)) / 2,
    );
  }
}

/** Line widths are rounded to this, in sheet units, so marks can share one path. */
const WIDTH_STEP = 0.25;
export const widthOf = (layer: LineLayer, index: number) =>
  Math.max(WIDTH_STEP, Math.round((layer.widths[index] as number) / WIDTH_STEP) * WIDTH_STEP);

/** Marks of a line layer gathered by width. */
export function byWidth(layer: LineLayer): Map<number, number[]> {
  const groups = new Map<number, number[]>();
  for (let i = 0; i < layer.widths.length; i++) {
    const width = widthOf(layer, i);
    const group = groups.get(width);
    if (group) group.push(i);
    else groups.set(width, [i]);
  }
  return groups;
}

export const markCount = (layer: Layer): number => layer.times.length;

const TAU = Math.PI * 2;

/** Draws into a canvas, or collects a path for one. */
export function canvasPen(path: CanvasPath): Pen {
  return {
    move: (x, y) => path.moveTo(x, y),
    line: (x, y) => path.lineTo(x, y),
    curve: (cx, cy, x, y) => path.quadraticCurveTo(cx, cy, x, y),
    circle: (x, y, radius) => {
      path.moveTo(x + radius, y);
      path.arc(x, y, radius, 0, TAU);
    },
    close: () => path.closePath(),
  };
}
