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
  /** Its size, in sizes of the small lines, where there is room for it. */
  scale: number;
}

/** One caption, or part of a column of them, set and ready to be put somewhere. */
interface SetCaption {
  object: TextObject;
  block: TextBlock;
  sizing: Sizing;
  text?: string;
  size: number;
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
  /** Whether the sheet follows the proportions of 2.0, and not those of 1.x. */
  readonly modern: boolean;
  /** Whether it follows those of 2.1 as well. */
  readonly careful: boolean;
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
    this.modern = (doc.layout?.rules ?? 1) >= 2;
    this.careful = (doc.layout?.rules ?? 1) >= 3;
    const texts = objects.filter(
      (object): object is TextObject =>
        object.kind === 'text' && !object.hidden && filled(object.text).trim() !== '',
    );
    this.#title = texts.find(({ role }) => role === 'title') ?? null;
    const artist = Math.max(1, doc.layout?.artist ?? 1);
    const captions = (roles: readonly string[]) =>
      texts
        .filter(({ role }) => roles.includes(role ?? ''))
        .map((object) => ({
          ...{ object, row: asRow(object.text, doc.range) },
          scale: object.role === 'artist' ? artist : 1,
        }));
    this.credits = captions(['artist', 'note']);
    this.facts = captions(['fact']);
    this.#art = objects.filter(({ role }) => role === 'art');
    this.#panels = objects.filter(({ role }) => role === 'panel' || role === 'frame');
    const first = this.credits[0]?.object ?? this.facts[0]?.object;
    const line = first && this.#natural(first, this.size);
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
    const sizing = this.#fitted(lines);
    const change = { style, sizing };
    const full = this.#set(object, { ...change, width, height });
    if (full.lines.length === 0) return null;
    const share = this.#share;
    // Its own box holds it exactly, which is what is left when it is taken out of the layout.
    const reach = Math.max(...full.lines.map((line) => line.width));
    const block = this.#set(object, {
      style,
      sizing: { ...this.#fitted(full.lines.length), exact: true },
      width: reach * share,
      height: (full.height + full.depth) * share,
    });
    return { block, width: block.width, height: block.height, depth: block.depth };
  }

  #fitted(lines: number): Extract<Sizing, { mode: 'fit' }> {
    return {
      mode: 'fit',
      lines,
      ...(this.modern && { even: true }),
      ...(this.careful && { careful: true }),
    };
  }

  /**
   * The largest of some drawings that leaves the title room to be one. Each is tried
   * with its title, the largest drawing first.
   */
  roomy<T extends { title: FittedTitle | null }>(tries: readonly (() => T)[]): T {
    let best = (tries[0] as () => T)();
    if (!this.modern) return best;
    for (const next of tries.slice(1)) {
      if (!best.title || best.title.block.size >= this.size * LEAST_TITLE) break;
      const other = next();
      if ((other.title?.block.size ?? 0) > best.title.block.size) best = other;
    }
    return best;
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
      sizing: { ...this.#fitted(block.lines.length), exact: true },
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

  #natural(object: TextObject, size: number): TextBlock {
    return this.#set(object, {
      style: { size },
      sizing: { mode: 'natural' },
      width: 0,
      height: 0,
    });
  }

  /** How long a caption is at its full size. */
  #length({ object, scale }: Caption): number {
    return this.#natural(object, this.size * scale).width;
  }

  /** A caption on one line, or two when that saves words from being cut. A name can take three. */
  wrap(caption: Caption, width: number): SetCaption {
    return this.#whole(caption, (lines) =>
      this.#within(caption, width, { mode: 'width', even: true, lines }),
    );
  }

  #whole({ object }: Caption, set: (lines: number) => SetCaption): SetCaption {
    const two = set(2);
    if (!this.modern || object.role !== 'artist' || !two.block.overflows) return two;
    const three = set(3);
    // One word that is too wide gains nothing from another line.
    return three.block.overflows ? two : three;
  }

  /** A caption on one line, cut where it does not fit. */
  single(caption: Caption, width: number): SetCaption {
    return this.#within(caption, width, { mode: 'width', lines: 1 });
  }

  /** A larger caption gives up its size before its name is cut, or broken without need. */
  #within({ object, scale }: Caption, width: number, sizing: Sizing, row?: string): SetCaption {
    const text = row === undefined ? {} : { text: row };
    const at = (size: number): SetCaption => {
      const leading = this.#leading(object, size);
      // Left alone, a caption keeps the leading it has.
      const style = size > this.size ? { size, leading } : { size: this.size };
      const block = this.#set(object, { ...text, style, sizing, width, height: 0 });
      return { object, block, sizing, size, leading, ...text };
    };
    if (scale > 1) {
      const whole = (this.size * width) / Math.max(this.#natural(object, this.size).width, 1e-6);
      // A hair smaller than the width allows, so that rounding does not cut it.
      const oneLine = Math.min(this.size * scale, whole * 0.999);
      if (oneLine >= this.size * Math.min(scale, 1.4)) return at(oneLine);
      const least = Math.max(1, oneLine / this.size);
      for (const share of sizing.mode === 'width' && sizing.lines === 1 ? [] : SHARES) {
        const size = this.size * (least + (scale - least) * share);
        const set = at(size);
        if (!set.block.overflows) return set;
      }
      if (least > 1) return at(this.size * least);
    }
    return at(this.size);
  }

  /** Large lines stand closer together, in proportion, than small ones. */
  #leading(object: TextObject, size: number): number {
    const { leading } = object.style;
    return size > this.size ? Math.min(leading, 1.15) : leading;
  }

  /** How far the capitals of a caption reach above those of a small line. */
  lift({ size }: Pick<SetCaption, 'size'>): number {
    return this.cap * (size / this.size - 1);
  }

  /** From the first baseline of a caption to that of the next. */
  #advance({ block, size, leading }: SetCaption): number {
    if (size <= this.size) return block.lines.length * this.step;
    return (block.lines.length - 1) * size * leading + this.step + (size - this.size) * 0.35;
  }

  /** From the first baseline of a stack to its last. */
  #drop(set: readonly SetCaption[]): number {
    const last = set.at(-1);
    if (!last) return 0;
    const whole = set.reduce((sum, caption) => sum + this.#advance(caption), 0);
    return whole - this.step - Math.max(0, last.size - this.size) * 0.35;
  }

  /** Puts a set caption where its first baseline starts. */
  put(
    caption: SetCaption,
    x: number,
    baseline: number,
    change: { fill?: Paint; up?: boolean; align?: Align } = {},
  ) {
    const { object, block, sizing, text, size, leading } = caption;
    const { width } = block.box;
    const height = Math.max(block.height, this.cap);
    const top = baseline - (block.lines[0]?.y ?? this.cap);
    this.patches.set(object.id, {
      place: change.up ? readingUp(top, x, width, height) : boxAt({ x, y: top, width, height }),
      sizing,
      style: { size, leading, ...(change.align && { align: change.align }) },
      ...(text !== undefined && { text }),
      ...(change.fill && { fill: change.fill }),
    });
  }

  /** What a line of captions has room for, first to last. */
  #line(width: number): SetCaption[] {
    const natural = (item: Caption, size: number): SetCaption => {
      const { object } = item;
      const block = this.#natural(object, size);
      const sizing: Sizing = { mode: 'natural' };
      return { object, block, sizing, size, leading: this.#leading(object, size) };
    };
    // The first three figures, whatever would fit, so sheets of one series match.
    let items = [...this.credits, ...this.facts.slice(0, 3)];
    let set = items.map((item) => natural(item, this.size * item.scale));
    const spare = () =>
      width -
      set.reduce((sum, { block }) => sum + block.width, 0) -
      (set.length - 1) * this.size * 1.6;
    const shorten = () => {
      [items, set] = [items.slice(0, -1), set.slice(0, -1)];
    };
    // Figures give way before names do, and a name is made smaller before the next one goes.
    while (items.length > Math.max(1, this.credits.length) && spare() < 0) shorten();
    const [first] = items;
    if (first && first.scale > 1 && items.length > 1 && spare() < 0) {
      const { width: long } = (set[0] as SetCaption).block;
      const size = (this.size * first.scale * (long + spare())) / long;
      set[0] = natural(first, Math.max(this.size, size * 0.999));
    }
    while (items.length > 1 && spare() < 0) shorten();
    return first && items.length === 1 ? [this.single(first, width)] : set;
  }

  /** How far a line of captions reaches above small capitals, where it holds a larger name. */
  rowLift(width: number): number {
    return this.#line(width).reduce((most, caption) => Math.max(most, this.lift(caption)), 0);
  }

  /** One line of captions, first flush left and last flush right. */
  row(x: number, baseline: number, width: number, change: { fill?: Paint } = {}): void {
    const set = this.#line(width);
    const used = set.reduce((sum, { block }) => sum + block.width, 0);
    const gap = (width - used) / Math.max(1, set.length - 1);
    let at = x;
    for (const caption of set) {
      this.put(caption, at, baseline, change);
      at += caption.block.width + gap;
    }
  }

  /** Captions side by side in the middle of a width, on as many lines as they need. */
  cluster(x: number, baseline: number, width: number, change: { fill?: Paint } = {}): number {
    let at = baseline;
    for (const { items, used, step } of this.#clusters(width)) {
      let left = x + (width - used) / 2;
      for (const { item, wide } of items) {
        this.put(this.single(item, Math.min(wide * 1.001, width)), left, at, change);
        left += wide + this.size * CLUSTER_GAP;
      }
      at += step;
    }
    return at;
  }

  /** How many lines a cluster takes. */
  clusterLines(width: number): number {
    return this.#clusters(width).length;
  }

  /** From the first baseline of a cluster to its last. */
  clusterDrop(width: number): number {
    const steps = this.#clusters(width).slice(0, -1);
    return steps.reduce((sum, { step }) => sum + step, 0);
  }

  #clusters(width: number) {
    const gap = this.size * CLUSTER_GAP;
    const rows: { items: { item: Caption; wide: number }[]; used: number }[] = [];
    for (const item of this.captions) {
      const wide = Math.min(width, this.#length(item));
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
    return rows.slice(0, alone ? 1 : 2).map((row) => {
      const largest = Math.max(...row.items.map(({ item }) => item.scale));
      // Room for what hangs below a large name, as in a stack.
      return { ...row, step: this.step + (largest - 1) * this.size * 0.35 };
    });
  }

  /** The same as `rowLift`, for the first line of a cluster. */
  clusterLift(width: number): number {
    const [first] = this.#clusters(width);
    const sizes = first?.items.map(({ item }) => this.size * item.scale) ?? [];
    return sizes.reduce((most, size) => Math.max(most, this.lift({ size })), 0);
  }

  /** The height of a stack, from the top of its first capitals to its last baseline. */
  stackHeight(items: readonly Caption[], width: number): number {
    const set = items.map((item) => this.wrap(item, width));
    const [first] = set;
    return first ? this.cap + this.lift(first) + this.#drop(set) : 0;
  }

  /** As many of the captions as a height has room for. */
  within(items: readonly Caption[], width: number, height: number): readonly Caption[] {
    let count = items.length;
    while (count > 0 && this.stackHeight(items.slice(0, count), width) > height) count--;
    return items.slice(0, count);
  }

  /** Captions one under another, the first where small capitals would stand on the baseline. */
  stack(
    items: readonly Caption[],
    x: number,
    baseline: number,
    width: number,
    change: { fill?: Paint; from?: 'top' | 'bottom'; align?: Align } = {},
  ): void {
    const set = items.map((item) => this.wrap(item, width));
    const [first] = set;
    if (!first) return;
    const start = change.from === 'bottom' ? -this.#drop(set) : this.lift(first);
    this.#pile(set, x, baseline + start, change);
  }

  #pile(
    set: readonly SetCaption[],
    x: number,
    from: number,
    change: { fill?: Paint; align?: Align },
  ): void {
    let at = from;
    for (const caption of set) {
      this.put(caption, x, at, change);
      at += this.#advance(caption);
    }
  }

  /** Stacks side by side, their first lines on one baseline. Returns the height of the tallest. */
  beside(parts: readonly (readonly Caption[])[], xs: readonly number[], y: number, width: number) {
    const sets = parts.map((part) => part.map((item) => this.wrap(item, width)));
    const lift = Math.max(0, ...sets.map(([first]) => (first ? this.lift(first) : 0)));
    const baseline = y + this.cap + lift;
    sets.forEach((set, i) => {
      this.#pile(set, xs[i] ?? 0, baseline, {});
    });
    if (sets.every((set) => set.length === 0)) return 0;
    return this.cap + lift + Math.max(...sets.map((set) => this.#drop(set)));
  }

  /** Captions that read upwards, one beside another. `x` is the top of the first small capitals. */
  upright(
    items: readonly Caption[],
    x: number,
    y: number,
    length: number,
    change: { fill?: Paint } = {},
  ): void {
    let at = x + this.cap;
    items.forEach((item, i) => {
      const caption = this.single(item, length);
      if (i === 0) at += this.lift(caption);
      this.put(caption, y, at, { ...change, up: true });
      at += this.#advance(caption);
    });
  }

  /** Names, then figures with their labels on the left and values on the right. */
  table(x: number, y: number, width: number, from: 'top' | 'bottom'): void {
    const set = this.#rows(width);
    const [first] = set;
    if (!first) return;
    let at = from === 'bottom' ? y - this.#fall(set) : y + this.lift(first);
    for (const caption of set) {
      this.put(caption, x, at);
      at += this.#advanceRow(caption);
    }
  }

  tableHeight(width: number): number {
    const set = this.#rows(width);
    const [first] = set;
    return first ? this.cap + this.lift(first) + this.#fall(set) : 0;
  }

  /** From the first baseline of a table to its last. */
  #fall(set: readonly SetCaption[]): number {
    const whole = set.reduce((sum, caption) => sum + this.#advanceRow(caption), 0);
    const last = set.at(-1);
    return whole - this.step * TABLE_STEP - Math.max(0, (last?.size ?? 0) - this.size) * 0.35;
  }

  #advanceRow(caption: SetCaption): number {
    const { block, size, leading } = caption;
    const step = this.step * TABLE_STEP;
    if (size <= this.size) return rowsOf(block) * step;
    return (rowsOf(block) - 1) * size * leading + step + (size - this.size) * 0.35;
  }

  #rows(width: number): SetCaption[] {
    return this.captions.map((caption) => {
      const { object, row, scale } = caption;
      return this.#whole(caption, (lines) => {
        const sizing: Sizing = { mode: 'width', even: true, lines };
        if (scale > 1) {
          const large = this.#within(caption, width, sizing, row);
          if (large.size > this.size) return large;
        }
        const leading = object.style.leading * TABLE_STEP;
        const style = { size: this.size, leading };
        const block = this.#set(object, { text: row, style, sizing, width, height: 0 });
        return { object, block, sizing, text: row, size: this.size, leading };
      });
    });
  }

  longest(items: readonly Caption[]): number {
    return items.reduce((most, item) => Math.max(most, this.#length(item)), 0);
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
/** How much of its extra size a name that does not fit tries to keep, step by step. */
const SHARES = [1, 0.85, 0.7, 0.55, 0.4, 0.3, 0.2, 0.1];
/** A title is one from this size on, in sizes of the small lines. */
const LEAST_TITLE = 4;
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
