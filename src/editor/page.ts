import { boxAt } from '../doc/arrange.ts';
import { detach } from '../doc/detach.ts';
import { formatOf } from '../doc/formats.ts';
import { layoutOf } from '../doc/layouts.ts';
import type { Strategy } from '../doc/page.ts';
import { LIMITS } from '../doc/read.ts';
import type { Doc, DocObject, LayoutChoice, Page, Palette } from '../doc/types.ts';
import { type Evaluated, leavesOf } from '../scene/evaluate.ts';
import { toLayout } from './actions.ts';
import { newShape } from './make.ts';
import { resizePage } from './sheet.ts';
import { namer } from './tree.ts';

/** What a person does to the sheet itself. */

const { least, most, ratio } = LIMITS.page;

/** The nearest size a sheet can have. */
export function pageSize(width: number, height: number): { width: number; height: number } {
  const hold = (length: number, low: number) => Math.min(most, Math.max(low, length));
  const w = hold(width, least);
  // The width is what was asked for, so the height gives way.
  return { width: w, height: Math.min(w * ratio, hold(height, Math.max(least, w / ratio))) };
}

export function setSize(
  doc: Doc,
  shown: Evaluated,
  size: { width?: number; height?: number },
  strategy: Strategy,
): Doc {
  const { page } = doc;
  const wish = { width: size.width ?? page.width, height: size.height ?? page.height };
  let next = pageSize(wish.width, wish.height);
  if (size.width === undefined) {
    const turned = pageSize(wish.height, wish.width);
    next = { width: turned.height, height: turned.width };
  }
  if (next.width === page.width && next.height === page.height) return doc;
  return resizePage(doc, shown, { ...next, format: 'custom' }, strategy);
}

/** A sheet of a known size, the way round that the present one has. */
export function setFormat(doc: Doc, shown: Evaluated, id: string, strategy: Strategy): Doc {
  const format = formatOf(id);
  if (!format) return doc;
  const [short, long] = format.size;
  const wide = doc.page.width > doc.page.height;
  const size = wide ? { width: long, height: short } : { width: short, height: long };
  const next = resizePage(doc, shown, { ...size, format: id }, strategy);
  return { ...next, page: { ...next.page, unit: format.unit } };
}

export const isWide = ({ page }: Doc): boolean => page.width > page.height;

/** Lays the sheet on its other side. */
export function turnPage(doc: Doc, shown: Evaluated, strategy: Strategy): Doc {
  const { width, height, format } = doc.page;
  if (width === height) return doc;
  return resizePage(doc, shown, { width: height, height: width, format }, strategy);
}

export const setPage = (doc: Doc, change: Partial<Page>): Doc => ({
  ...doc,
  page: { ...doc.page, ...change },
});

/** The ways to lay out a sheet, or none, which leaves everything exactly where it is. */
export function setLayout(doc: Doc, shown: Evaluated, id: string | null): Doc {
  if (id === (doc.layout?.id ?? null)) return doc;
  if (id === null) {
    const all = new Set(leavesOf(doc.objects).map((leaf) => leaf.id));
    return { ...detach(doc, all, shown), layout: null };
  }
  if (!layoutOf(id)) return doc;
  const choice: LayoutChoice = {
    ...(doc.layout ?? { title: 1, caption: 0.0165, rules: 3 }),
    id,
  };
  const next = { ...withParts(doc, id), layout: choice };
  // Without a layout every object was placed by hand, so the new one gets them all.
  return doc.layout ? next : layAll(next);
}

/** Adds what a layout cannot do without, such as the solid area its words stand in. */
export function withParts(doc: Doc, id: string): Doc {
  const have = new Set(leavesOf(doc.objects).map(({ role }) => role));
  const lacking = (layoutOf(id)?.needs ?? []).filter((role) => !have.has(role));
  if (lacking.length === 0) return doc;
  const name = namer(doc);
  const { width, height } = doc.page;
  // Only until the layout puts it somewhere.
  const everywhere = boxAt({ x: 0, y: 0, width, height });
  const parts = lacking.map((role): DocObject => {
    const { name: _, ...shape } = newShape(doc, 'rect', everywhere);
    const fill = role === 'frame' ? 'paper' : 'ink1';
    return { ...shape, id: name(role), role, auto: true, fill, stroke: 'none', strokeWidth: 0 };
  });
  // Over the artwork and under the words.
  const isWords = (object: DocObject): boolean =>
    object.kind === 'group'
      ? object.children.some(isWords)
      : object.kind === 'text' && object.role !== undefined;
  const first = doc.objects.findIndex(isWords);
  const at = first < 0 ? doc.objects.length : first;
  return { ...doc, objects: [...doc.objects.slice(0, at), ...parts, ...doc.objects.slice(at)] };
}

/** The same sheet with nothing on it, to build one up from nothing. */
export const emptied = (doc: Doc): Doc =>
  doc.objects.length === 0 && doc.layout === null ? doc : { ...doc, layout: null, objects: [] };

/** Gives every object that has a part in the layout back to it. */
export const layAll = (doc: Doc): Doc =>
  toLayout(
    doc,
    leavesOf(doc.objects).map(({ id }) => id),
  );

export const tuneLayout = (doc: Doc, change: Partial<Omit<LayoutChoice, 'id'>>): Doc =>
  doc.layout ? { ...doc, layout: { ...doc.layout, ...change } } : doc;

export const MOST_INKS = 8;

const own = (doc: Doc, palette: Omit<Palette, 'id'>): Doc => ({
  ...doc,
  palette: { id: 'custom', ...palette },
});

export const setPaper = (doc: Doc, paper: string): Doc =>
  own(doc, { paper, inks: doc.palette.inks });
export const setInk = (doc: Doc, index: number, hex: string): Doc =>
  own(doc, {
    paper: doc.palette.paper,
    inks: doc.palette.inks.map((ink, i) => (i === index ? hex : ink)),
  });

export function addInk(doc: Doc): Doc {
  const { paper, inks } = doc.palette;
  if (inks.length >= MOST_INKS) return doc;
  return own(doc, { paper, inks: [...inks, inks.at(-1) ?? '#000000'] });
}

export function dropInk(doc: Doc, index: number): Doc {
  const { paper, inks } = doc.palette;
  if (inks.length < 2 || !inks[index]) return doc;
  return own(doc, { paper, inks: inks.filter((_, i) => i !== index) });
}

/** The main ink becomes the paper, and the paper the main ink. */
export function invert(doc: Doc): Doc {
  const { paper, inks } = doc.palette;
  const [first, ...rest] = inks as readonly [string, ...string[]];
  return own(doc, { paper: first, inks: [paper, ...rest] });
}

/** Every ink moves one place on, so each part of the sheet gets the colour of another. */
export function rotateInks(doc: Doc): Doc {
  const { paper, inks } = doc.palette;
  return own(doc, { paper, inks: [...inks.slice(1), ...inks.slice(0, 1)] });
}
