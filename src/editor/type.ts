import type { Align, Curve, Doc, Leaf, Page, Sizing, TextObject, TextStyle } from '../doc/types.ts';
import type { CatalogueFace, CatalogueFamily, FontAxis } from '../fonts/catalogue.ts';
import { nearestFace } from '../fonts/library.ts';
import type { Evaluated } from '../scene/evaluate.ts';
import { type TextBlock, unbrokenWidth } from '../text/layout.ts';
import { adjust } from './adjust.ts';

/** What a person does to the type of a text. Each takes the object as it is seen. */

export const setStyle = (object: TextObject, part: Partial<TextStyle>): TextObject => ({
  ...object,
  style: { ...object.style, ...part },
});

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export const faceFor = (family: CatalogueFamily, style: TextStyle): CatalogueFace =>
  nearestFace(family, style) as CatalogueFace;

/** What can be varied about the face a style uses. A drawing with one weight has nothing. */
export function axesFor(family: CatalogueFamily, style: TextStyle): readonly FontAxis[] {
  const face = faceFor(family, style);
  if (face.weight !== undefined) return face.axes ?? [];
  return face.axes ?? family.axes;
}

export const axisValue = (style: TextStyle, { tag, min, max, default: start }: FontAxis): number =>
  clamp(style.axes[tag] ?? start, min, max);

/** A cut with a name: one of the files, or a weight that a variable font has a name for. */
export interface NamedCut {
  id: string;
  name: string;
  italic: boolean;
  axes: Readonly<Record<string, number>>;
}

const COMMON: Readonly<Record<number, string>> = {
  ...{ 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium' },
  ...{ 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black', 950: 'ExtraBlack' },
};

/** Every cut of a family that a list can name, upright ones first, light to heavy. */
export function cutsOf(family: CatalogueFamily): NamedCut[] {
  const weights = Object.entries(family.weights);
  const nameOf = (weight: number) =>
    weights.find(([, value]) => value === weight)?.[0] ?? COMMON[weight] ?? String(weight);
  const cuts = family.faces.flatMap((face): Omit<NamedCut, 'id'>[] => {
    const italic = face.italic ?? false;
    const fixed = { ...(face.width !== undefined && { wdth: face.width }) };
    const wide = face.width !== undefined && face.width !== 100 ? ` ${face.width}%` : '';
    const end = (name: string) =>
      `${name}${face.name ? '' : wide}${italic && !/italic|oblique/i.test(name) ? ' Italic' : ''}`;
    if (face.weight !== undefined) {
      const axes = { ...fixed, wght: face.weight };
      return [{ name: end(face.name ?? nameOf(face.weight)), italic, axes }];
    }
    const range = (face.axes ?? family.axes).find(({ tag }) => tag === 'wght');
    const named = weights.filter(([, w]) => !range || (w >= range.min && w <= range.max));
    if (!range || named.length === 0)
      return [{ name: end(face.name ?? 'Regular'), italic, axes: fixed }];
    return named.map(([name, wght]) => ({ name: end(name), italic, axes: { ...fixed, wght } }));
  });
  const heavy = ({ axes }: Omit<NamedCut, 'id'>) => axes.wght ?? 400;
  return cuts
    .map((cut, i) => ({ ...cut, id: `cut-${i}` }))
    .sort((a, b) => Number(a.italic) - Number(b.italic) || heavy(a) - heavy(b));
}

/** The named cut a style is exactly on, if there is one. */
export function cutOf(cuts: readonly NamedCut[], { italic, axes }: TextStyle): NamedCut | null {
  if (cuts.length === 1) return cuts[0] as NamedCut;
  const weights = new Set(cuts.map((cut) => cut.axes.wght));
  return (
    cuts.find(
      (cut) =>
        cut.italic === italic &&
        Object.entries(cut.axes).every(
          ([tag, value]) =>
            (axes[tag] ?? (tag === 'wdth' ? 100 : 400)) === value ||
            // A single weight is used for every wish.
            (tag === 'wght' && weights.size === 1),
        ),
    ) ?? null
  );
}

/**
 * Another family, as near to the present look as it has. Settings that it has
 * no use for go, so that nothing hidden comes back later.
 */
export function setFont(object: TextObject, family: CatalogueFamily): TextObject {
  const { style } = object;
  const wish = { ...style, font: family.id };
  const italic = style.italic && family.faces.some((face) => face.italic);
  const face = nearestFace(family, { ...wish, italic }) as CatalogueFace;
  const own = face.axes ?? family.axes;
  const axes: Record<string, number> = {};
  if (face.weight !== undefined) axes.wght = face.weight;
  if (face.width !== undefined) axes.wdth = face.width;
  for (const { tag, min, max } of own) {
    const value = style.axes[tag];
    if (value !== undefined && axes[tag] === undefined) axes[tag] = clamp(value, min, max);
  }
  const known = new Set(['kern', 'liga', 'clig', ...family.features]);
  const features = Object.fromEntries(
    Object.entries(style.features).filter(([tag]) => known.has(tag)),
  );
  return setStyle(object, { font: family.id, italic, axes, features });
}

/**
 * Two families for the whole sheet: one for what is its title, the other for
 * all other words. Without a title, the largest words are taken for it.
 */
export function setPair(
  doc: Doc,
  shown: Evaluated,
  title: CatalogueFamily,
  text: CatalogueFamily,
): Doc {
  const texts = [...shown.objects.values()].filter((leaf) => leaf.kind === 'text' && !leaf.locked);
  const sizeOf = ({ id }: Leaf) => shown.blocks.get(id)?.size ?? 0;
  const titled = texts.filter(({ role }) => role === 'title');
  const largest = texts.reduce<Leaf | null>(
    (best, leaf) => (!leaf.hidden && (!best || sizeOf(leaf) > sizeOf(best)) ? leaf : best),
    null,
  );
  const heads = new Set((titled.length ? titled : largest ? [largest] : []).map(({ id }) => id));
  return adjust(
    doc,
    shown,
    texts.map(({ id }) => id),
    (leaf: Leaf) =>
      leaf.kind === 'text' ? setFont(leaf, heads.has(leaf.id) ? title : text) : leaf,
  );
}

export const setCut = (object: TextObject, { italic, axes }: NamedCut): TextObject =>
  setStyle(object, { italic, axes: { ...object.style.axes, ...axes } });

export const setAxis = (object: TextObject, tag: string, value: number): TextObject =>
  setStyle(object, { axes: { ...object.style.axes, [tag]: value } });

/** Features that are on unless a text says otherwise. */
const USUAL: ReadonlySet<string> = new Set(['kern', 'liga', 'clig', 'calt']);

const FEATURE_NAMES: Readonly<Record<string, string>> = {
  kern: 'Kerning',
  liga: 'Ligatures',
  dlig: 'Rare ligatures',
  hlig: 'Historical ligatures',
  calt: 'Contextual letters',
  case: 'Signs for capitals',
  smcp: 'Small capitals',
  c2sc: 'Capitals as small capitals',
  titl: 'Titling capitals',
  swsh: 'Swashes',
  cswh: 'Swashes in context',
  salt: 'Other letters',
  frac: 'Fractions',
  zero: 'Zero with a slash',
  lnum: 'Lining figures',
  onum: 'Old-style figures',
  pnum: 'Proportional figures',
  tnum: 'Figures of one width',
};

/** Of these only one can be on. */
const RIVALS = [
  ['lnum', 'onum'],
  ['pnum', 'tnum'],
] as const;

export interface Feature {
  tag: string;
  name: string;
  on: boolean;
}

export function featuresOf(family: CatalogueFamily, style: TextStyle): Feature[] {
  const order = Object.keys(FEATURE_NAMES);
  const rank = (tag: string) => (order.includes(tag) ? order.indexOf(tag) : order.length);
  return [...new Set(['kern', ...family.features])]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((tag) => ({
      tag,
      name:
        family.featureNames[tag] ??
        FEATURE_NAMES[tag] ??
        (/^ss\d\d$/.test(tag) ? `Stylistic set ${Number(tag.slice(2))}` : tag),
      on: (style.features[tag] ?? (USUAL.has(tag) ? 1 : 0)) > 0,
    }));
}

export function setFeature(object: TextObject, tag: string, on: boolean): TextObject {
  const features: Record<string, number> = { ...object.style.features };
  // Two kinds of ligature go by one name for a person.
  for (const own of tag === 'liga' ? ['liga', 'clig'] : [tag]) {
    if (on === USUAL.has(own)) delete features[own];
    else features[own] = on ? 1 : 0;
  }
  if (on) {
    for (const pair of RIVALS) {
      if ((pair as readonly string[]).includes(tag)) {
        for (const other of pair) if (other !== tag) delete features[other];
      }
    }
  }
  return setStyle(object, { features });
}

/** Changes how a text and its box depend on each other, without changing how large it looks. */
export function setSizing(
  object: TextObject,
  mode: Sizing['mode'],
  block: TextBlock | undefined,
): TextObject {
  const { sizing } = object;
  if (mode === sizing.mode) return object;
  const lines = Math.max(1, block?.lines.length ?? 1);
  const next: Sizing =
    mode === 'natural' || mode === 'width'
      ? { mode }
      : mode === 'box'
        ? { mode, down: 'start', overflow: 'show' }
        : { mode, lines, careful: true };
  // A fitted text has a size that only its box knew.
  const size = sizing.mode === 'fit' && block?.lines.length ? block.size : object.style.size;
  return { ...setStyle(object, { size }), sizing: next };
}

/** Another size. A text that was fitted to its box is not any more, but breaks its lines as before. */
export function setSize(object: TextObject, size: number): TextObject {
  const free: TextObject =
    object.sizing.mode === 'fit' ? { ...object, sizing: { mode: 'width' } } : object;
  return setStyle(free, { size });
}

export function setCurve(
  object: TextObject,
  kind: Exclude<Curve['kind'], 'path'> | null,
  block: TextBlock | undefined,
  page: Pick<Page, 'width' | 'height'>,
): TextObject {
  if (kind === (object.curve?.kind ?? null)) return object;
  const { curve: _, ...rest } = object;
  if (kind === null) return rest;
  // Nothing fits bent words to a box, so they keep the size they had in it.
  const size = object.sizing.mode === 'fit' && block?.lines.length ? block.size : object.style.size;
  const free: TextObject = {
    ...setStyle(rest, { size }),
    ...(object.sizing.mode === 'fit' && { sizing: { mode: 'natural' } as const }),
  };
  const wide = block ? unbrokenWidth(block) : 0;
  if (kind === 'arc') {
    // A title of several lines becomes one, which has to stay on the sheet.
    const most = wide > 0 ? (page.width * 0.9) / wide : size;
    return { ...setStyle(free, { size: Math.min(size, most) }), curve: { kind, bend: 30 } };
  }
  // Large enough for the words to go most of the way round, but never larger
  // than the sheet has room for. Then it is the words that give way.
  const short = Math.min(page.width, page.height);
  const across = Math.min(Math.max(((wide * size) / Math.PI) * 1.2, size * 3), short * 0.6);
  const type = Math.min(size, across / 3, wide > 0 ? (across * Math.PI * 0.85) / wide : size);
  // The letters stand on the outside of the circle.
  const reach = across / 2 + type;
  const onto = (at: number, length: number) => clamp(at, reach, Math.max(reach, length - reach));
  const { x, y } = object.place;
  return {
    ...setStyle(free, { size: type, align: 'centre' }),
    place: {
      ...{ ...object.place, width: across, height: across },
      ...{ x: onto(x, page.width), y: onto(y, page.height) },
    },
    curve: { kind, at: 0, inside: false },
  };
}

export const ALIGNS: readonly { id: Align; name: string }[] = [
  { id: 'start', name: 'Start' },
  { id: 'centre', name: 'Centre' },
  { id: 'end', name: 'End' },
  { id: 'justify', name: 'Both edges' },
];
