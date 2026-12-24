import type { Layer } from '../art/geometry.ts';
import type { Sheet, SheetInk } from '../sheet/model.ts';
import { clipToArt, compositeOf, drawLayer, drawMarks, drawNode, drawPaper } from './canvas.ts';

/** How much of the finished artwork shows before its moment comes. */
const GHOST = 0.13;

interface Plate {
  layer: Layer;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  /** Marks in the order they sound. */
  order: Uint32Array;
  printed: number;
}

/**
 * Prints a sheet in time with its sound. Every ink builds up on its own plate,
 * so the finished print stacks exactly as the still one does.
 */
export class FollowPrint {
  readonly #sheet: Sheet;
  readonly #scale: number;
  readonly #rows: number;
  readonly #under: HTMLCanvasElement;
  readonly #over: HTMLCanvasElement;
  readonly #plates: Plate[];
  #time = 0;

  /** `rows` is how many lines of time a compound shape layer runs over. */
  constructor(sheet: Sheet, scale: number, rows: number) {
    this.#sheet = sheet;
    this.#scale = scale;
    this.#rows = rows;

    const ghost = this.#surface();
    clipToArt(ghost.context, sheet);
    for (const layer of sheet.layers) {
      drawLayer(
        ghost.context,
        layer,
        sheet.inks[layer.ink as SheetInk],
        sheet.blends[layer.ink as SheetInk],
      );
    }
    const under = this.#surface();
    drawPaper(under.context, sheet);
    under.context.globalAlpha = GHOST;
    under.context.drawImage(ghost.canvas, 0, 0, sheet.width, sheet.height);
    this.#under = under.canvas;
    ghost.canvas.width = 0;

    const over = this.#surface();
    for (const node of sheet.nodes) drawNode(over.context, node);
    this.#over = over.canvas;

    this.#plates = sheet.layers.map((layer) => {
      const { canvas, context } = this.#surface();
      clipToArt(context, sheet);
      context.fillStyle = sheet.inks[layer.ink as SheetInk];
      context.strokeStyle = sheet.inks[layer.ink as SheetInk];
      const order = Uint32Array.from(layer.times, (_, i) => i).sort(
        (a, b) => (layer.times[a] as number) - (layer.times[b] as number),
      );
      return { layer, canvas, context, order, printed: 0 };
    });
  }

  /** Draws the sheet as it stands at `time`. `lead` is how long a mark counts as new. */
  draw(target: CanvasRenderingContext2D, time: number, lead: number): void {
    const { width, height, blends, inks } = this.#sheet;
    if (time < this.#time) this.#clear();
    this.#time = time;
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.globalCompositeOperation = 'source-over';
    target.drawImage(this.#under, 0, 0);
    for (const plate of this.#plates) {
      this.#print(plate, time);
      target.globalCompositeOperation = compositeOf(blends[plate.layer.ink as SheetInk]);
      target.drawImage(plate.canvas, 0, 0);
    }
    target.setTransform(this.#scale, 0, 0, this.#scale, 0, 0);
    target.save();
    clipToArt(target, this.#sheet);
    for (const { layer, order, printed } of this.#plates) {
      if (isCompound(layer)) continue;
      let first = printed;
      while (first > 0 && (layer.times[order[first - 1] as number] as number) > time - lead)
        first--;
      target.globalCompositeOperation = compositeOf(blends[layer.ink as SheetInk]);
      target.fillStyle = inks[layer.ink as SheetInk];
      target.strokeStyle = inks[layer.ink as SheetInk];
      // The marks now sounding print heavier, then settle.
      drawMarks(target, layer, order, first, printed, Math.min(width, height) / 380);
    }
    target.restore();
    target.globalCompositeOperation = 'source-over';
    target.drawImage(this.#over, 0, 0, width, height);
  }

  /** Gives the pixel memory back now. */
  close(): void {
    for (const canvas of [this.#under, this.#over, ...this.#plates.map((plate) => plate.canvas)]) {
      canvas.width = 0;
    }
  }

  #print(plate: Plate, time: number): void {
    const { layer, context, order } = plate;
    if (isCompound(layer)) {
      this.#uncover(plate, time);
      return;
    }
    let end = plate.printed;
    while (end < order.length && (layer.times[order[end] as number] as number) <= time) end++;
    if (end > plate.printed) drawMarks(context, layer, order, plate.printed, end);
    plate.printed = end;
  }

  /** One path with holes cannot print mark by mark, so it is uncovered from the left instead. */
  #uncover({ layer, context }: Plate, time: number): void {
    const { art } = this.#sheet;
    context.save();
    context.beginPath();
    const height = art.height / this.#rows;
    for (let row = 0; row < this.#rows; row++) {
      const share = Math.min(1, Math.max(0, time * this.#rows - row));
      context.rect(art.x, art.y + row * height, art.width * share, height);
    }
    context.clip();
    context.clearRect(art.x, art.y, art.width, art.height);
    drawLayer(context, layer, this.#sheet.inks[layer.ink as SheetInk], 'normal');
    context.restore();
  }

  #clear(): void {
    const { width, height } = this.#sheet;
    for (const plate of this.#plates) {
      plate.context.clearRect(0, 0, width, height);
      plate.printed = 0;
    }
  }

  #surface() {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(this.#sheet.width * this.#scale);
    canvas.height = Math.round(this.#sheet.height * this.#scale);
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    context.scale(this.#scale, this.#scale);
    return { canvas, context };
  }
}

const isCompound = (layer: Layer) => layer.kind === 'shapes' && layer.compound;
