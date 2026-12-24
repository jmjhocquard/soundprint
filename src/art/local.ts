import type { Box, Layer } from './geometry.ts';

/**
 * A frame measured in line units with its corner at zero. Families that pack,
 * clip or trace work in here, so the picture cannot depend on where the frame
 * is or how large it prints.
 */
export interface Frame {
  width: number;
  height: number;
  short: number;
  long: number;
  /** Time runs down a tall frame and across any other. Pitch takes the other side. */
  tall: boolean;
  time(x: number, y: number): number;
  pitch(x: number, y: number): number;
  place(time: number, pitch: number): [number, number];
}

export function frameOf(box: Box, unit: number): Frame {
  // Two scales of one frame may differ in the last digit, which must not tip any comparison.
  const width = Math.round((box.width / unit) * 1000) / 1000;
  const height = Math.round((box.height / unit) * 1000) / 1000;
  const tall = height > width * 1.02;
  return {
    width,
    height,
    short: Math.min(width, height),
    long: Math.max(width, height),
    tall,
    time: (x, y) => (tall ? y / height : x / width),
    pitch: (x, y) => (tall ? x / width : 1 - y / height),
    place: (time, pitch) =>
      tall ? [pitch * width, time * height] : [time * width, (1 - pitch) * height],
  };
}

/** Outlines may lean over the edge by this much, for seams and round corners, before it counts. */
const HAIR = 1;

/**
 * Moves finished layers from their frame to the page. With `edge`, what leans
 * over the edge by a hair is flattened against it. More than that is a mistake
 * in the family, and stays in sight: a picture that is meant to run off the
 * sheet has to be cut by `clipToBox`.
 */
export function toPage(layers: Layer[], box: Box, unit: number, edge?: Frame): Layer[] {
  const flat = (at: number, most: number) => {
    const inside = Math.max(0, Math.min(most, at));
    return Math.abs(at - inside) <= HAIR ? inside : at;
  };
  for (const layer of layers) {
    const { points } = layer;
    if (edge) {
      for (let i = 0; i < points.length; i += 2) {
        points[i] = flat(points[i] as number, edge.width);
        points[i + 1] = flat(points[i + 1] as number, edge.height);
      }
    }
    for (let i = 0; i < points.length; i += 2) {
      points[i] = box.x + (points[i] as number) * unit;
      points[i + 1] = box.y + (points[i + 1] as number) * unit;
    }
    const sizes = layer.kind === 'dots' ? layer.radii : layer.kind === 'lines' ? layer.widths : [];
    for (let i = 0; i < sizes.length; i++) (sizes[i] as number) *= unit;
  }
  return layers;
}

export interface Squares {
  columns: number;
  rows: number;
  /** The side of a square, as near to equal both ways as whole numbers allow. */
  width: number;
  height: number;
}

/** Fills a frame with squares, `across` of them on its short side, but none smaller than 12 units. */
export function squares(frame: Frame, across: number): Squares {
  const side = Math.max(12, frame.short / across);
  const columns = Math.max(1, Math.round(frame.width / side));
  const rows = Math.max(1, Math.round(frame.height / side));
  return { columns, rows, width: frame.width / columns, height: frame.height / rows };
}

/**
 * Attacks of one piece often sit in a narrow band of pitch. This spreads them
 * over the frame, in the same order and with the same shares between them.
 */
export function spreadPitch(moments: readonly { pitch: number }[]): (pitch: number) => number {
  let [low, high] = [1, 0];
  for (const { pitch } of moments) [low, high] = [Math.min(low, pitch), Math.max(high, pitch)];
  const span = Math.max(high - low, 0.1);
  const from = (low + high - span) / 2;
  return (pitch) => Math.max(0, Math.min(1, (pitch - from) / span));
}
