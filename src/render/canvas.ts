import type { Layer } from '../art/geometry.ts';
import { type Blend, FACES, type Sheet, type SheetInk, type SheetNode } from '../sheet/model.ts';
import { byWidth, markCount, needsPlate, type Pen, traceMark, widthOf } from './pen.ts';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const TAU = Math.PI * 2;

export function canvasPen(path: Path2D | Context): Pen {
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

export const compositeOf = (blend: Blend): GlobalCompositeOperation =>
  blend === 'normal' ? 'source-over' : blend;

/** Draws a whole sheet. The context must already be scaled to sheet units. */
export function drawSheet(context: Context, sheet: Sheet, options: { paper: boolean }): void {
  if (options.paper) drawPaper(context, sheet);
  context.save();
  clipToArt(context, sheet);
  for (const layer of sheet.layers) {
    drawLayer(
      context,
      layer,
      sheet.inks[layer.ink as SheetInk],
      sheet.blends[layer.ink as SheetInk],
    );
  }
  context.restore();
  for (const node of sheet.nodes) drawNode(context, node);
}

export function drawPaper(context: Context, { paper, width, height }: Sheet): void {
  context.fillStyle = paper;
  context.fillRect(0, 0, width, height);
}

export function clipToArt(context: Context, { art }: Sheet): void {
  context.beginPath();
  context.rect(art.x, art.y, art.width, art.height);
  context.clip();
}

export function drawLayer(context: Context, layer: Layer, colour: string, blend: Blend): void {
  if (needsPlate(layer, blend)) {
    drawPlate(context, layer, colour, blend);
    return;
  }
  context.save();
  context.globalCompositeOperation = compositeOf(blend);
  context.fillStyle = colour;
  context.strokeStyle = colour;
  const pen = canvasPen(context);
  if (layer.kind === 'lines') {
    setStroke(context);
    for (const [width, marks] of byWidth(layer)) {
      context.lineWidth = width;
      context.beginPath();
      for (const mark of marks) traceMark(layer, mark, pen);
      context.stroke();
    }
  } else {
    context.beginPath();
    for (let i = 0; i < markCount(layer); i++) traceMark(layer, i, pen);
    context.fill(layer.kind === 'shapes' && layer.compound ? 'evenodd' : 'nonzero');
  }
  context.restore();
}

/** Rows of pixels put together at a time, so a large print never needs a second full canvas. */
const PLATE_ROWS = 1024;

function drawPlate(context: Context, layer: Layer, colour: string, blend: Blend): void {
  const { width, height } = context.canvas;
  const plate = new OffscreenCanvas(width, Math.min(height, PLATE_ROWS));
  const ink = plate.getContext('2d');
  if (!ink) throw new Error('This browser has no canvas left to draw on.');
  const matrix = context.getTransform();
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalCompositeOperation = compositeOf(blend);
  for (let top = 0; top < height; top += PLATE_ROWS) {
    ink.setTransform(1, 0, 0, 1, 0, 0);
    ink.clearRect(0, 0, width, plate.height);
    ink.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f - top);
    drawLayer(ink, layer, colour, 'normal');
    context.drawImage(plate, 0, top);
  }
  context.restore();
  // Gives the pixel memory back now.
  plate.width = 0;
}

/** Draws some marks of a layer, in order. Used to follow playback. */
export function drawMarks(
  context: Context,
  layer: Layer,
  marks: ArrayLike<number>,
  from: number,
  to: number,
  extra = 0,
): void {
  const pen = canvasPen(context);
  if (layer.kind === 'lines') {
    setStroke(context);
    for (let i = from; i < to; i++) {
      const mark = marks[i] as number;
      context.lineWidth = widthOf(layer, mark) + extra;
      context.beginPath();
      traceMark(layer, mark, pen);
      context.stroke();
    }
    return;
  }
  context.beginPath();
  for (let i = from; i < to; i++) traceMark(layer, marks[i] as number, pen);
  context.fill();
}

function setStroke(context: Context): void {
  context.lineCap = 'round';
  context.lineJoin = 'round';
}

export function drawNode(context: Context, node: SheetNode): void {
  context.fillStyle = node.fill;
  if (node.kind === 'path') context.fill(new Path2D(node.d));
  else if (node.kind === 'rect') context.fillRect(node.x, node.y, node.width, node.height);
  else {
    context.save();
    context.transform(...node.matrix);
    const { fallback, weight } = FACES[node.face];
    context.font = `${weight} ${node.size}px ${fallback}`;
    const natural = context.measureText(node.text).width;
    if (natural > 0) context.scale(node.width / natural, 1);
    context.fillText(node.text, 0, 0);
    context.restore();
  }
}
