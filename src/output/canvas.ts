import type { Layer } from '../art/geometry.ts';
import { canvasPen } from '../render/canvas.ts';
import { byWidth, markCount, traceMark } from '../render/pen.ts';
import { IDENTITY, invert, type Matrix, times } from '../scene/matrix.ts';
import type {
  ArtNode,
  BranchNode,
  Fill,
  GradientFill,
  Ink,
  PathNode,
  PictureNode,
  Scene,
  SceneNode,
  SolidFill,
  TextureNode,
} from '../scene/types.ts';
import type { Outline } from '../text/path.ts';
import { type Pictures, printed, type Raster, tileFor, tileRaster } from './rasters.ts';
import {
  type Bounds,
  boundsOf,
  clipOf,
  isEmpty,
  isPlain,
  MITRE,
  meet,
  moved,
  needsPlate,
  rectOutline,
  scaleOf,
  sheetBounds,
  traceOutline,
} from './trace.ts';

export type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Something to draw on, and the way from the page, in millimetres, to its pixels. */
interface Surface {
  context: Context;
  view: Matrix;
  width: number;
  height: number;
}

export interface DrawOptions {
  /** Left out, the picture lies on what the canvas already shows. */
  ground: boolean;
  pictures: Pictures;
}

/** Draws a scene. `view` leads from the page to the pixels of the canvas. */
export function drawScene(
  context: Context,
  scene: Scene,
  view: Matrix,
  { ground, pictures }: DrawOptions,
): void {
  const { width, height } = context.canvas;
  const surface: Surface = { context, view, width, height };
  context.save();
  context.globalAlpha = 1;
  context.globalCompositeOperation = 'source-over';
  if (ground && scene.ground) {
    fillOutline(surface, rectOutline(sheetBounds(scene, true)), IDENTITY, scene.ground, false);
  }
  drawNodes(surface, scene.nodes, pictures);
  context.restore();
}

function drawNodes(surface: Surface, nodes: readonly SceneNode[], pictures: Pictures): void {
  for (const node of nodes) {
    if (isEmpty(onSurface(surface, boundsOf(node)))) continue;
    surface.context.save();
    drawNode(surface, node, pictures);
    surface.context.restore();
  }
}

function drawNode(surface: Surface, node: SceneNode, pictures: Pictures): void {
  switch (node.kind) {
    case 'path':
      drawPath(surface, node);
      break;
    case 'art':
      for (const ink of node.inks) {
        surface.context.save();
        drawInk(surface, node, ink);
        surface.context.restore();
      }
      break;
    case 'picture':
      drawPicture(surface, node, pictures);
      break;
    case 'texture':
      drawTexture(surface, node);
      break;
    case 'branch':
      drawBranch(surface, node, pictures);
      break;
    default:
      node satisfies never;
  }
}

/** Whole pixels that some part of the page falls on, with one to spare for soft edges. */
function onSurface({ view, width, height }: Surface, bounds: Bounds): Bounds {
  if (!(bounds[0] <= bounds[2] && bounds[1] <= bounds[3])) return [0, 0, 0, 0];
  const [left, top, right, bottom] = moved(bounds, view);
  return meet(
    [Math.floor(left) - 1, Math.floor(top) - 1, Math.ceil(right) + 1, Math.ceil(bottom) + 1],
    [0, 0, width, height],
  );
}

const compositeOf = (blend: string) =>
  (blend === 'normal' ? 'source-over' : blend) as GlobalCompositeOperation;

/** Draws something apart, then lays it on the surface as one thing. */
function apart(
  surface: Surface,
  bounds: Bounds,
  { alpha, blend }: { alpha: number; blend: string },
  draw: (inner: Surface) => void,
): void {
  const box = onSurface(surface, bounds);
  if (isEmpty(box)) return;
  const [left, top] = box;
  const [width, height] = [box[2] - left, box[3] - top];
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser has no canvas left to draw on.');
  draw({ context, view: times([1, 0, 0, 1, -left, -top], surface.view), width, height });
  const { context: target } = surface;
  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.globalAlpha = alpha;
  target.globalCompositeOperation = compositeOf(blend);
  target.drawImage(canvas, left, top);
  target.restore();
  // Gives the pixel memory back now.
  canvas.width = 0;
}

const setMatrix = (context: Context, [a, b, c, d, e, f]: Matrix) =>
  context.setTransform(a, b, c, d, e, f);

function clipToRect({ context, view }: Surface, matrix: Matrix, box: Bounds): void {
  setMatrix(context, times(view, matrix));
  context.beginPath();
  context.rect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
  context.clip();
}

const outlines = new WeakMap<object, Path2D>();

function outlinePath(outline: Outline): Path2D {
  let path = outlines.get(outline);
  if (!path) {
    const made = new Path2D();
    const pen = canvasPen(made);
    traceOutline(outline, {
      ...pen,
      cubic: (ax, ay, bx, by, x, y) => made.bezierCurveTo(ax, ay, bx, by, x, y),
    });
    path = made;
    outlines.set(outline, path);
  }
  return path;
}

const rgba = ({ hex, alpha }: { hex: string; alpha: number }) =>
  `${hex}${Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0')}`;

/** A gradient in its own coordinates, where it runs from 0 to 1. */
function unitGradient(context: Context, { type, stops }: GradientFill): CanvasGradient {
  const gradient =
    type === 'linear'
      ? context.createLinearGradient(0, 0, 1, 0)
      : context.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const stop of stops) gradient.addColorStop(stop.at, rgba(stop));
  return gradient;
}

function setSolid(context: Context, fill: SolidFill): void {
  context.globalAlpha *= fill.alpha;
  context.fillStyle = fill.hex;
  context.strokeStyle = fill.hex;
}

const lastOf = ({ stops }: GradientFill): SolidFill => ({
  type: 'solid',
  hex: stops.at(-1)?.hex ?? '#000000',
  alpha: stops.at(-1)?.alpha ?? 0,
});

/** Fills an outline. The state of the context decides how it mixes. */
function fillOutline(
  { context, view }: Surface,
  outline: Outline,
  matrix: Matrix,
  fill: Fill,
  evenOdd: boolean,
): void {
  const rule = evenOdd ? 'evenodd' : 'nonzero';
  const back = fill.type === 'solid' ? null : invert(fill.matrix);
  if (fill.type === 'solid' || !back) {
    context.save();
    setSolid(context, fill.type === 'solid' ? fill : lastOf(fill));
    setMatrix(context, times(view, matrix));
    context.fill(outlinePath(outline), rule);
    context.restore();
    return;
  }
  // The gradient is drawn in its own coordinates, and the outline is brought there.
  const path = new Path2D();
  const [a, b, c, d, e, f] = back;
  path.addPath(outlinePath(outline), { a, b, c, d, e, f });
  setMatrix(context, times(view, times(matrix, fill.matrix)));
  context.fillStyle = unitGradient(context, fill);
  context.fill(path, rule);
}

function drawPath(surface: Surface, node: PathNode): void {
  const { context } = surface;
  const { outline, matrix, evenOdd, fill, stroke, alpha, blend } = node;
  context.globalAlpha = alpha;
  context.globalCompositeOperation = compositeOf(blend);
  if (fill) fillOutline(surface, outline, matrix, fill, evenOdd);
  if (!stroke) return;
  const line = (target: Surface) => {
    setMatrix(target.context, times(target.view, matrix));
    target.context.lineWidth = stroke.width;
    target.context.lineCap = stroke.cap;
    target.context.lineJoin = 'miter';
    target.context.miterLimit = MITRE;
    target.context.setLineDash([...stroke.dash]);
    target.context.stroke(outlinePath(outline));
  };
  if (stroke.fill.type === 'solid') {
    setSolid(context, stroke.fill);
    line(surface);
    return;
  }
  const { fill: gradient } = stroke;
  if (!invert(gradient.matrix)) {
    setSolid(context, lastOf(gradient));
    line(surface);
    return;
  }
  // The matrix of a gradient would pull the stroke out of shape as well, so
  // the stroke is drawn first and the gradient then goes only where it is.
  apart(surface, boundsOf(node), { alpha, blend }, (inner) => {
    line(inner);
    inner.context.globalCompositeOperation = 'source-in';
    const whole = times(inner.view, times(matrix, gradient.matrix));
    const back = invert(whole);
    const all = back && moved([0, 0, inner.width, inner.height], back);
    if (!all) return;
    setMatrix(inner.context, whole);
    inner.context.fillStyle = unitGradient(inner.context, gradient);
    inner.context.fillRect(all[0], all[1], all[2] - all[0], all[3] - all[1]);
  });
}

/** The paths of a layer. Lines have one for each width. */
const layers = new WeakMap<Layer, readonly { width: number; path: Path2D }[]>();

function layerPaths(layer: Layer) {
  let paths = layers.get(layer);
  if (!paths) {
    const trace = (marks: Iterable<number>) => {
      const path = new Path2D();
      const pen = canvasPen(path);
      for (const mark of marks) traceMark(layer, mark, pen);
      return path;
    };
    paths =
      layer.kind === 'lines'
        ? [...byWidth(layer)].map(([width, marks]) => ({ width, path: trace(marks) }))
        : [{ width: 0, path: trace(Array(markCount(layer)).keys()) }];
    layers.set(layer, paths);
  }
  return paths;
}

function drawLayer(
  { context, view }: Surface,
  matrix: Matrix,
  layer: Layer,
  hex: string,
  [dx, dy]: readonly [number, number] = [0, 0],
): void {
  setMatrix(context, times(view, times(matrix, [1, 0, 0, 1, dx, dy])));
  context.fillStyle = hex;
  context.strokeStyle = hex;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  const rule = layer.kind === 'shapes' && layer.compound ? 'evenodd' : 'nonzero';
  for (const { width, path } of layerPaths(layer)) {
    if (layer.kind === 'lines') {
      context.lineWidth = width;
      context.stroke(path);
    } else context.fill(path, rule);
  }
}

function drawInk(surface: Surface, node: ArtNode, ink: Ink): void {
  const { x, y, width, height } = node.frame;
  const { layer, hex, alpha, blend, dx, dy } = ink;
  clipToRect(surface, node.matrix, [x, y, x + width, y + height]);
  if (needsPlate(layer, blend, alpha)) {
    apart(surface, boundsOf(node), ink, (inner) =>
      drawLayer(inner, node.matrix, layer, hex, [dx, dy]),
    );
    return;
  }
  surface.context.globalAlpha = alpha;
  surface.context.globalCompositeOperation = compositeOf(blend);
  drawLayer(surface, node.matrix, layer, hex, [dx, dy]);
}

const canvases = new WeakMap<Raster, OffscreenCanvas>();

/** Pixels in a form that can be drawn with a matrix and a blend. */
function canvasOf(raster: Raster): OffscreenCanvas {
  let canvas = canvases.get(raster);
  if (!canvas) {
    canvas = new OffscreenCanvas(raster.width, raster.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser has no canvas left to draw on.');
    const image = context.createImageData(raster.width, raster.height);
    image.data.set(raster.data);
    context.putImageData(image, 0, 0);
    canvases.set(raster, canvas);
  }
  return canvas;
}

function drawPicture(surface: Surface, node: PictureNode, pictures: Pictures): void {
  const raster = pictures(node.asset);
  if (!raster) return;
  const { context, view } = surface;
  const { x, y, width, height } = node.picture;
  clipToRect(surface, node.matrix, [0, 0, node.width, node.height]);
  context.globalAlpha = node.alpha;
  context.globalCompositeOperation = compositeOf(node.blend);
  const look = printed(node, raster);
  if (look.kind === 'dots') {
    const place: Matrix = [width / look.width, 0, 0, height / look.height, x, y];
    drawLayer(surface, times(node.matrix, place), look.layer, node.hex);
    return;
  }
  setMatrix(context, times(view, node.matrix));
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvasOf(look.raster), x, y, width, height);
}

const tiles = new Map<string, OffscreenCanvas>();
const MOST_TILES = 16;

function drawTexture({ context, view }: Surface, node: TextureNode): void {
  const { texture, grain, amount, seed, hex, width, height } = node;
  const matrix = times(view, node.matrix);
  const tile = tileFor(node, scaleOf(matrix));
  const key = [texture, grain, amount, seed, hex, tile.size].join(' ');
  const canvas = tiles.get(key) ?? canvasOf(tileRaster(tile, hex));
  // The one that was used last goes to the end, and the first one is given up.
  tiles.delete(key);
  tiles.set(key, canvas);
  if (tiles.size > MOST_TILES) tiles.delete(tiles.keys().next().value as string);
  const pattern = context.createPattern(canvas, 'repeat');
  if (!pattern) return;
  const scale = tile.length / tile.size;
  pattern.setTransform({ a: scale, b: 0, c: 0, d: scale, e: 0, f: 0 });
  setMatrix(context, matrix);
  context.globalAlpha = node.alpha;
  context.globalCompositeOperation = compositeOf(node.blend);
  context.imageSmoothingEnabled = true;
  context.fillStyle = pattern;
  context.fillRect(0, 0, width, height);
}

function drawBranch(surface: Surface, branch: BranchNode, pictures: Pictures): void {
  const { mask, children } = branch;
  const clip = clipOf(branch);
  if (clip) {
    setMatrix(surface.context, times(surface.view, clip.matrix));
    surface.context.clip(outlinePath(clip.outline), clip.evenOdd ? 'evenodd' : 'nonzero');
  }
  if (isPlain(branch)) {
    drawNodes(surface, children, pictures);
    return;
  }
  const bounds = boundsOf(branch);
  apart(surface, bounds, branch, (inner) => {
    drawNodes(inner, children, pictures);
    if (!mask || clip) return;
    const keep = { alpha: 1, blend: 'destination-in' };
    // As wide as the branch, because what the mask does not reach has to go too.
    apart(inner, bounds, keep, (cover) => drawNodes(cover, mask, pictures));
  });
}
