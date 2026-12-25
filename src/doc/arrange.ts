import type { Box } from '../art/geometry.ts';
import type { TextBlock } from '../text/layout.ts';
import { asRow } from './fields.ts';
import type { Placement } from './page.ts';
import type {
  Align,
  Curve,
  Doc,
  DocObject,
  Paint,
  Sizing,
  TextObject,
  TextStyle,
} from './types.ts';

/** What a layout decides about one object. Everything left out stays as the object has it. */
export interface Patch {
  place: Placement;
  /** Line unit of an artwork. */
  line?: number;
  text?: string;
  style?: Partial<TextStyle>;
  sizing?: Sizing;
  /** There, but undefined, it takes a curve away. */
  curve?: Curve | undefined;
  fill?: Paint;
  hidden?: boolean;
}

export type Arranged = ReadonlyMap<string, Patch>;

/** Sets a text of the document, its fields filled in, with some things changed. */
export type SetText = (
  object: TextObject,
  change: {
    text?: string;
    style?: Partial<TextStyle>;
    sizing: Sizing;
    width: number;
    height: number;
  },
) => TextBlock;

/** Upright box to placement. */
export const boxAt = ({ x, y, width, height }: Box): Placement => ({
  x: x + width / 2,
  y: y + height / 2,
  width,
  height,
  turn: 0,
  flipX: false,
  flipY: false,
});

const HIDDEN: Placement = boxAt({ x: 0, y: 0, width: 1, height: 1 });

interface Caption {
  object: TextObject;
  /** In its own words, and as a row of a table. */
  row: string;
}

/** One caption, or part of a column of them, set and ready to be put somewhere. */
interface SetCaption {
  object: TextObject;
  block: TextBlock;
  sizing: Sizing;
  text?: string;
  leading: number;
}

export interface FitBox {
  width: number;
  height: number;
  lines: number;
}

export interface FittedTitle {
  block: TextBlock;
  width: number;
  /** From the top of the first line to the last baseline. */
  height: number;
  /** Below that. */
  depth: number;
}

/** Everything a layout works with. Lengths are millimetres. */
export class Desk {
  readonly width: number;
  readonly height: number;
  /** Shorter side. */
  readonly short: number;
  readonly margin: number;
  readonly wide: boolean;
  readonly tall: boolean;
  /** Type size of captions, the height of their capitals and the step between their lines. */
  readonly size: number;
  readonly cap: number;
  readonly step: number;
  readonly credits: readonly Caption[];
  readonly facts: readonly Caption[];
  readonly bleed: number;
  readonly patches = new Map<string, Patch>();
  readonly #set: SetText;
  readonly #share: number;
  readonly #title: TextObject | null;
  readonly #art: readonly DocObject[];
  readonly #panels: readonly DocObject[];

  constructor(
    doc: Doc,
    objects: readonly DocObject[],
    set: SetText,
    filled: (t: string) => string,
  ) {
    const { page } = doc;
    this.width = page.width;
    this.height = page.height;
    this.short = Math.min(page.width, page.height);
    this.margin = page.margin;
    this.bleed = page.bleed;
    this.wide = page.width / page.height > 1.2;
    this.tall = page.height / page.width > 1.1;
    this.size = (doc.layout?.caption ?? 0.0165) * this.short;
    this.#share = Math.max(0.05, Math.min(1, doc.layout?.title ?? 1));
    this.#set = set;
    const texts = objects.filter(
      (object): object is TextObject =>
        object.kind === 'text' && !object.hidden && filled(object.text).trim() !== '',
    );
    this.#title = texts.find(({ role }) => role === 'title') ?? null;
    const captions = (roles: readonly string[]) =>
      texts
        .filter(({ role }) => roles.includes(role ?? ''))
        .map((object) => ({ object, row: asRow(object.text, doc.range) }));
    this.credits = captions(['artist', 'note']);
    this.facts = captions(['fact']);
    this.#art = objects.filter(({ role }) => role === 'art');
    this.#panels = objects.filter(({ role }) => role === 'panel' || role === 'frame');
    const first = this.credits[0]?.object ?? this.facts[0]?.object;
    const line = first && this.natural(first);
    this.cap = line?.lines[0] ? line.lines[0].y : this.size * 0.7;
    this.step = this.size * (first?.style.leading ?? 1.45);
    // Whatever a layout does not use is not printed.
    for (const { id, role } of objects) {
      if (role && role !== 'art') this.patches.set(id, { place: HIDDEN, hidden: true });
    }
  }

  get captions(): readonly Caption[] {
    return [...this.credits, ...this.facts];
  }

  /** Whether every artwork is one that stays inside a circle. */
  get round(): boolean {
    const isRound = (art: DocObject) =>
      art.kind === 'art' && ROUND.includes(`${art.family}/${art.form}`);
    return this.#art.length > 0 && this.#art.every(isRound);
  }

  /** The artwork runs into the bleed wherever it reaches the edge of the sheet. */
  art(box: Box): void {
    const place = boxAt(this.#bled(box));
    for (const { id } of this.#art) this.patches.set(id, { place, line: this.short / 1000 });
  }

  #bled(box: Box): Box {
    const { width, height, bleed } = this;
    const [left, top] = [box.x <= 0 ? -bleed : box.x, box.y <= 0 ? -bleed : box.y];
    const right = box.x + box.width >= width - 1e-6 ? width + bleed : box.x + box.width;
    const bottom = box.y + box.height >= height - 1e-6 ? height + bleed : box.y + box.height;
    return {
      x: left,
      y: top,
      width: Math.max(right - left, this.short * 0.02),
      height: Math.max(bottom - top, this.short * 0.02),
    };
  }

  /** Finds the size and breaks that let the title print largest in a box. */
  fit({ width, height, lines }: FitBox, style: Partial<TextStyle> = {}): FittedTitle | null {
    const object = this.#title;
    if (!object || !(width > 0) || !(height > 0)) return null;
    const change = { style, sizing: { mode: 'fit', lines } as const };
    const full = this.#set(object, { ...change, width, height });
    if (full.lines.length === 0) return null;
    const share = this.#share;
    const exact = { mode: 'fit', lines: full.lines.length, exact: true } as const;
    // Its own box holds it exactly, which is what is left when it is taken out of the layout.
    const reach = Math.max(...full.lines.map((line) => line.width));
    const block = this.#set(object, {
      style,
      sizing: exact,
      width: reach * share,
      height: (full.height + full.depth) * share,
    });
    return { block, width: block.width, height: block.height, depth: block.depth };
  }

  title(
    { block }: FittedTitle,
    x: number,
    y: number,
    change: { fill?: Paint; style?: Partial<TextStyle>; up?: boolean } = {},
  ): void {
    const object = this.#title as TextObject;
    const { width, height } = block.box;
    this.patches.set(object.id, {
      place: change.up ? readingUp(x, y, width, height) : boxAt({ x, y, width, height }),
      sizing: { mode: 'fit', lines: block.lines.length, exact: true },
      curve: undefined,
      style: { ...change.style, size: block.size },
      ...(change.fill && { fill: change.fill }),
    });
  }

  /**
   * The title on a ring, its letters standing outside it and inside `outer`. It is
   * as large as `most`, or smaller where it would run into itself. Returns the
   * radius of the ring.
   */
  ring(x: number, y: number, outer: number, most: number): number {
    const object = this.#title;
    if (!object) return outer;
    const text = this.#set(object, {
      style: { size: most },
      sizing: { mode: 'natural' },
      width: 0,
      height: 0,
    });
    if (text.lines.length === 0) return outer;
    // Letters of a size s stand on a ring of radius outer - s, and have to fit around it.
    const round = 2 * Math.PI * 0.86;
    const ems = text.width / most;
    const size = Math.min(most, (round * outer) / (ems + round)) * this.#share;
    const radius = outer - size;
    const side = radius * 2;
    this.patches.set(object.id, {
      place: boxAt({ x: x - radius, y: y - radius, width: side, height: side }),
      sizing: { mode: 'natural' },
      curve: { kind: 'circle', at: 0, inside: false },
      style: { size, align: 'centre' },
    });
    return radius;
  }

  natural(object: TextObject): TextBlock {
    return this.#set(object, {
      style: { size: this.size },
      sizing: { mode: 'natural' },
      width: 0,
      height: 0,
    });
  }

  /** A caption on one line, or two when that saves words from being cut. */
  wrap({ object }: Caption, width: number): SetCaption {
    const sizing: Sizing = { mode: 'width', even: true, lines: 2 };
    const block = this.#set(object, { style: { size: this.size }, sizing, width, height: 0 });
    return { object, block, sizing, leading: object.style.leading };
  }

  /** A caption on one line, cut where it does not fit. */
  single({ object }: Caption, width: number): SetCaption {
    const sizing: Sizing = { mode: 'width', lines: 1 };
    const block = this.#set(object, { style: { size: this.size }, sizing, width, height: 0 });
    return { object, block, sizing, leading: object.style.leading };
  }

  /** Puts a set caption where its first baseline starts. */
  put(
    caption: SetCaption,
    x: number,
    baseline: number,
    change: { fill?: Paint; up?: boolean; align?: Align } = {},
  ) {
    const { object, block, sizing, text, leading } = caption;
    const { width } = block.box;
    const height = Math.max(block.height, this.cap);
    const top = baseline - (block.lines[0]?.y ?? this.cap);
    this.patches.set(object.id, {
      place: change.up ? readingUp(top, x, width, height) : boxAt({ x, y: top, width, height }),
      sizing,
      style: { size: this.size, leading, ...(change.align && { align: change.align }) },
      ...(text !== undefined && { text }),
      ...(change.fill && { fill: change.fill }),
    });
  }

  /** One line of captions, first flush left and last flush right. */
  row(x: number, baseline: number, width: number, change: { fill?: Paint } = {}): void {
    // Length, channels and peak, whatever would fit, so sheets of one series match.
    let items = [...this.credits, ...this.facts.slice(0, 3)].map((item) => ({
      item,
      block: this.natural(item.object),
    }));
    const used = (list: typeof items) => list.reduce((sum, { block }) => sum + block.width, 0);
    // Figures give way before names do.
    while (items.length > 1 && used(items) + (items.length - 1) * this.size * 1.6 > width) {
      items = items.slice(0, -1);
    }
    const [only] = items;
    if (!only) return;
    if (items.length === 1) {
      this.put(this.single(only.item, width), x, baseline, change);
      return;
    }
    const gap = (width - used(items)) / (items.length - 1);
    let at = x;
    for (const { item, block } of items) {
      const { object } = item;
      this.put(
        { object, block, sizing: { mode: 'natural' }, leading: object.style.leading },
        at,
        baseline,
        change,
      );
      at += block.width + gap;
    }
  }

  /** Captions side by side in the middle of a width, on as many lines as they need. */
  cluster(x: number, baseline: number, width: number, change: { fill?: Paint } = {}): number {
    let at = baseline;
    for (const { items, used } of this.#clusters(width)) {
      let left = x + (width - used) / 2;
      for (const { item, wide } of items) {
        this.put(this.single(item, Math.min(wide * 1.001, width)), left, at, change);
        left += wide + this.size * CLUSTER_GAP;
      }
      at += this.step;
    }
    return at;
  }

  /** How many lines a cluster takes. */
  clusterLines(width: number): number {
    return this.#clusters(width).length;
  }

  #clusters(width: number) {
    const gap = this.size * CLUSTER_GAP;
    const rows: { items: { item: Caption; wide: number }[]; used: number }[] = [];
    for (const item of this.captions) {
      const wide = Math.min(width, this.natural(item.object).width);
      const row = rows.at(-1);
      if (row && row.used + gap + wide <= width) {
        row.items.push({ item, wide });
        row.used += gap + wide;
      } else rows.push({ items: [{ item, wide }], used: wide });
    }
    // Two lines hold names and the first figures. More would be a paragraph, and
    // a figure alone on the second looks forgotten.
    const second = rows[1]?.items ?? [];
    const [only] = second;
    const alone = second.length === 1 && only && this.facts.includes(only.item);
    return rows.slice(0, alone ? 1 : 2);
  }

  /** The height of a stack, from the top of its first capitals to its last baseline. */
  stackHeight(items: readonly Caption[], width: number): number {
    const lines = items.reduce((sum, item) => sum + this.wrap(item, width).block.lines.length, 0);
    return lines ? this.cap + (lines - 1) * this.step : 0;
  }

  /** As many of the captions as a height has room for. */
  within(items: readonly Caption[], width: number, height: number): readonly Caption[] {
    let count = items.length;
    while (count > 0 && this.stackHeight(items.slice(0, count), width) > height) count--;
    return items.slice(0, count);
  }

  /** Captions one under another. Returns the baseline after the last. */
  stack(
    items: readonly Caption[],
    x: number,
    baseline: number,
    width: number,
    change: { fill?: Paint; from?: 'top' | 'bottom'; align?: Align } = {},
  ): number {
    const set = items.map((item) => this.wrap(item, width));
    const lines = set.reduce((sum, { block }) => sum + block.lines.length, 0);
    let at = change.from === 'bottom' ? baseline - (lines - 1) * this.step : baseline;
    for (const caption of set) {
      this.put(caption, x, at, change);
      at += caption.block.lines.length * this.step;
    }
    return at;
  }

  /** Names, then figures with their labels on the left and values on the right. */
  table(x: number, y: number, width: number, from: 'top' | 'bottom'): void {
    const set = this.#rows(width);
    const step = this.step * TABLE_STEP;
    const lines = set.reduce((sum, { block }) => sum + rowsOf(block), 0);
    let at = from === 'bottom' ? y - (lines - 1) * step : y;
    for (const caption of set) {
      this.put(caption, x, at);
      at += rowsOf(caption.block) * step;
    }
  }

  tableHeight(width: number): number {
    const lines = this.#rows(width).reduce((sum, { block }) => sum + rowsOf(block), 0);
    return lines ? this.cap + (lines - 1) * this.step * TABLE_STEP : 0;
  }

  #rows(width: number): SetCaption[] {
    return this.captions.map(({ object, row }) => {
      const sizing: Sizing = { mode: 'width', even: true, lines: 2 };
      const leading = object.style.leading * TABLE_STEP;
      const style = { size: this.size, leading };
      const block = this.#set(object, { text: row, style, sizing, width, height: 0 });
      return { object, block, sizing, text: row, leading };
    });
  }

  longest(items: readonly Caption[]): number {
    return items.reduce((most, { object }) => Math.max(most, this.natural(object).width), 0);
  }

  /** A solid area that runs off the sheet wherever it reaches an edge. */
  solid(box: Box): void {
    this.panel(this.#bled(box), 0);
  }

  /** A solid area behind words, and a rim of bare paper around it. */
  panel(box: Box, rim: number): void {
    for (const { id, role } of this.#panels) {
      // Without a rim it would only show as a hair of paper around the solid.
      if (role === 'frame' && rim === 0) continue;
      const out = role === 'frame' ? rim : 0;
      this.patches.set(id, {
        place: boxAt({
          x: box.x - out,
          y: box.y - out,
          width: box.width + out * 2,
          height: box.height + out * 2,
        }),
      });
    }
  }
}

const ROUND: readonly string[] = ['orbit/groove', 'orbit/halo', 'orbit/needles', 'field/rings'];
const TABLE_STEP = 1.15;
/** Between captions of a cluster, in type sizes. */
const CLUSTER_GAP = 2.4;
/** Lines counted once, however many parts tabs cut them into. */
const rowsOf = (block: TextBlock) => new Set(block.lines.map(({ y }) => y)).size;

/** A box turned a quarter anticlockwise. `x` is the top of its text, `y` where the text starts. */
function readingUp(x: number, y: number, width: number, height: number): Placement {
  return {
    x: x + height / 2,
    y: y - width / 2,
    width,
    height,
    turn: -90,
    flipX: false,
    flipY: false,
  };
}
