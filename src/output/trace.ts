import type { Layer } from '../art/geometry.ts';
import { byWidth, type Pen } from '../render/pen.ts';
import { at, type Matrix } from '../scene/matrix.ts';
import { eachPoint } from '../scene/outline.ts';
import type { BranchNode, Fill, PathNode, Scene, SceneNode } from '../scene/types.ts';
import type { Outline } from '../text/path.ts';

/** What canvas, SVG and PDF have to agree on. */

export interface OutlinePen extends Pen {
  cubic(ax: number, ay: number, bx: number, by: number, x: number, y: number): void;
}

/** Corners sharper than this are cut off. Every format has another default. */
export const MITRE = 4;

export function traceOutline(outline: Outline, pen: OutlinePen): void {
  const n = (i: number) => outline[i] as number;
  for (let i = 0; i < outline.length; ) {
    switch (outline[i++]) {
      case 0:
        pen.move(n(i), n(i + 1));
        i += 2;
        break;
      case 1:
        pen.line(n(i), n(i + 1));
        i += 2;
        break;
      case 2:
        pen.curve(n(i), n(i + 1), n(i + 2), n(i + 3));
        i += 4;
        break;
      case 3:
        pen.cubic(n(i), n(i + 1), n(i + 2), n(i + 3), n(i + 4), n(i + 5));
        i += 6;
        break;
      default:
        pen.close();
    }
  }
}

/**
 * An ink goes down in one pass and does not darken where its own lines cross.
 * Lines of several widths take several strokes, so they are put together
 * before anything below shows through them.
 */
export const needsPlate = (layer: Layer, blend: string, alpha: number): boolean =>
  (blend !== 'normal' || alpha < 1) && layer.kind === 'lines' && byWidth(layer).size > 1;

/** Left, top, right and bottom. */
export type Bounds = readonly [number, number, number, number];

export const NOWHERE: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
export const isEmpty = ([left, top, right, bottom]: Bounds) => !(left < right && top < bottom);
export const join = (a: Bounds, b: Bounds): Bounds => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];
export const meet = (a: Bounds, b: Bounds): Bounds => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
];

/** The upright box around a turned one. */
export function moved([left, top, right, bottom]: Bounds, matrix: Matrix): Bounds {
  const corners = [
    at(matrix, left, top),
    at(matrix, right, top),
    at(matrix, right, bottom),
    at(matrix, left, bottom),
  ];
  const [x, y] = [corners.map((corner) => corner[0]), corners.map((corner) => corner[1])];
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
}

const known = new WeakMap<object, Bounds>();

/** Of an outline, in its own coordinates. */
export function outlineBounds(outline: Outline): Bounds {
  let bounds = known.get(outline);
  if (!bounds) {
    let [left, top, right, bottom] = NOWHERE;
    eachPoint(outline, (x, y) => {
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    });
    bounds = [left, top, right, bottom];
    known.set(outline, bounds);
  }
  return bounds;
}

/** Everything a node can touch, in millimetres on the page. */
export function boundsOf(node: SceneNode): Bounds {
  switch (node.kind) {
    case 'path': {
      const [left, top, right, bottom] = outlineBounds(node.outline);
      const reach = node.stroke ? (node.stroke.width / 2) * MITRE : 0;
      return moved([left - reach, top - reach, right + reach, bottom + reach], node.matrix);
    }
    case 'art': {
      const { x, y, width, height } = node.frame;
      return moved([x, y, x + width, y + height], node.matrix);
    }
    case 'picture':
    case 'texture':
      return moved([0, 0, node.width, node.height], node.matrix);
    case 'branch': {
      const inside = node.children.map(boundsOf).reduce(join, NOWHERE);
      return node.mask ? meet(inside, node.mask.map(boundsOf).reduce(join, NOWHERE)) : inside;
    }
  }
}

/** The one plain outline a group is cut to, if that is all its mask is. */
export function clipOf({ mask }: BranchNode): PathNode | null {
  const [only] = mask ?? [];
  if (mask?.length !== 1 || only?.kind !== 'path') return null;
  const { fill, stroke, alpha } = only;
  return fill?.type === 'solid' && fill.alpha >= 1 && alpha >= 1 && !stroke ? only : null;
}

/** Whether nothing in a node looks at what is below it, except by covering it. */
const covers = (node: SceneNode): boolean => {
  if (node.kind === 'art') return node.inks.every(({ blend }) => blend === 'normal');
  // What is in a branch only ever meets the branch.
  return node.blend === 'normal';
};

/** Whether a group gives the same picture without being put together on its own. */
export const isPlain = (branch: BranchNode): boolean =>
  branch.alpha >= 1 &&
  branch.blend === 'normal' &&
  (!branch.mask || clipOf(branch) !== null) &&
  branch.children.every(covers);

const WHITE = '#ffffff';
const whiteFill = (fill: Fill | null): Fill | null => {
  if (!fill) return null;
  if (fill.type === 'solid') return { ...fill, hex: WHITE };
  return { ...fill, stops: fill.stops.map((stop) => ({ ...stop, hex: WHITE })) };
};

/**
 * A mask shows what its nodes cover, whatever their colours. SVG and PDF read
 * masks by lightness, so there everything in them is made white.
 */
export const whitened = (nodes: readonly SceneNode[]): SceneNode[] => nodes.map(whitenedNode);

function whitenedNode(node: SceneNode): SceneNode {
  switch (node.kind) {
    case 'path':
      return {
        ...node,
        blend: 'normal',
        fill: whiteFill(node.fill),
        stroke: node.stroke && { ...node.stroke, fill: whiteFill(node.stroke.fill) as Fill },
      };
    case 'art': {
      const inks = node.inks.map((ink) => ({ ...ink, hex: WHITE, blend: 'normal' as const }));
      return { ...node, inks };
    }
    case 'picture': {
      const coloured = node.treatment === 'none' || node.treatment === 'grey';
      const treatment = coloured ? 'silhouette' : node.treatment;
      return { ...node, blend: 'normal', hex: WHITE, treatment };
    }
    case 'texture':
      return { ...node, blend: 'normal', hex: WHITE };
    case 'branch':
      return {
        ...node,
        blend: 'normal',
        mask: node.mask && whitened(node.mask),
        children: whitened(node.children),
      };
  }
}

/** How much a matrix enlarges, whichever way. */
export const scaleOf = ([a, b, c, d]: Matrix): number =>
  Math.max(Math.hypot(a, b), Math.hypot(c, d));

/**
 * Decimals that keep a coordinate within a hundredth of a millimetre of its
 * place on paper, and finer on small pages, which are often enlarged. Letters
 * and shapes get twice the precision of artwork, which has far more points.
 */
export function decimalsFor(scene: Scene, matrix: Matrix, kind: 'art' | 'outline'): number {
  const page = Math.min(0.02, Math.min(scene.width, scene.height) / 20_000);
  const step = kind === 'art' ? page : page / 2;
  return Math.max(0, Math.min(5, Math.ceil(Math.log10(scaleOf(matrix) / step) - 1e-9)));
}

/** Without an exponent, a trailing zero or a minus zero. */
export function plain(value: number, decimals: number): string {
  const text = value.toFixed(decimals);
  const short = text.includes('.') ? text.replace(/\.?0+$/, '') : text;
  return short === '-0' ? '0' : short;
}

/** Dashes and gaps as a file writes them. Empty when they are so small that nothing of them is left. */
export function dashOf(dash: readonly number[]): string {
  const parts = dash.map((part) => plain(part, 4));
  return parts.some((part) => part !== '0') ? parts.join(' ') : '';
}

/** The part of the page that is put out, in millimetres. */
export const sheetBounds = ({ width, height, bleed }: Scene, withBleed: boolean): Bounds =>
  withBleed ? [-bleed, -bleed, width + bleed, height + bleed] : [0, 0, width, height];

export const rectOutline = ([left, top, right, bottom]: Bounds): Outline => [
  ...[0, left, top, 1, right, top, 1, right, bottom, 1, left, bottom, 4],
];
