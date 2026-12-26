import type { ArtRequest } from '../art/generate.ts';
import type { Box, Layer } from '../art/geometry.ts';
import type { InkPlan } from '../art/inks.ts';
import type { Moment } from '../art/moment.ts';
import type { Range } from '../art/passage.ts';
import type { SoundMap } from '../audio/soundmap.ts';
import type { Arranged, Patch, SetText } from '../doc/arrange.ts';
import {
  expandStops,
  isGradient,
  overprint,
  type Resolved,
  rampColours,
  resolveColour,
} from '../doc/colour.ts';
import { fieldsOf, fillIn } from '../doc/fields.ts';
import { arrange } from '../doc/layouts.ts';
import { drawnAt } from '../doc/motion.ts';
import type { Placement } from '../doc/page.ts';
import type {
  ArtObject,
  Blend,
  Doc,
  DocObject,
  ImageObject,
  Leaf,
  Paint,
  Palette,
  ShapeObject,
  TextObject,
} from '../doc/types.ts';
import { layOutText, type TextBlock, type TextRequest, type Typefaces } from '../text/layout.ts';
import { runsOn } from '../text/shape.ts';
import { type Matrix, matrixOf, times } from './matrix.ts';
import { shapeOutline, textOutline } from './outline.ts';
import type { Fill, Ink, PathNode, Scene, SceneNode } from './types.ts';

/** Artwork units to one line unit. */
export const ART_UNIT = 3;

/** Artwork as it was drawn, and the frame it was drawn for. */
export interface DrawnArt {
  layers: readonly Layer[];
  box: Box;
}

/** Everything a document refers to but does not hold. Looking something up never waits. */
export interface Resources {
  /** A new object whenever a font has arrived, because set texts are remembered with it. */
  faces: Typefaces;
  sound(id: string): SoundMap | null;
  /** Finished artwork by `ArtWanted.key`. */
  art(key: string): readonly Layer[] | undefined;
  /** What an object showed last, to stand in while its new artwork is drawn. */
  earlier?(id: string): DrawnArt | undefined;
}

/** Artwork that has to be drawn. */
export interface ArtWanted {
  id: string;
  key: string;
  sound: string;
  request: ArtRequest;
}

export interface Notice {
  id: string;
  kind: /** Words were cut, or run out of their box. */
    | 'overflows'
    /** Characters no loaded font has. `detail` holds them. */
    | 'characters'
    /** Its font is not there yet. `detail` is its name. */
    | 'font'
    /** Nothing of it is on the sheet. */
    | 'outside'
    /** Its outline cannot be read. */
    | 'outline'
    /** The sound it is drawn from is not there. */
    | 'sound'
    /** It is drawn, and its settings leave nothing of the sound to see. */
    | 'empty';
  detail: string;
}

export interface Evaluated {
  scene: Scene;
  /** Every leaf as the layout and its own text leave it, hidden ones too. */
  objects: ReadonlyMap<string, Leaf>;
  /** What the layout decided about those that follow it. */
  arranged: Arranged;
  blocks: ReadonlyMap<string, TextBlock>;
  /** What each artwork shows once it is drawn. */
  art: ReadonlyMap<string, ArtWanted>;
  /** Those of them that are not drawn yet. */
  missing: readonly ArtWanted[];
  notices: readonly Notice[];
}

/** Every leaf of a tree, back to front. */
export function leavesOf(objects: readonly DocObject[]): Leaf[] {
  return objects.flatMap((object) =>
    object.kind === 'group' ? leavesOf(object.children) : [object],
  );
}

const MOST_TEXTS = 600;
const texts = new WeakMap<Typefaces, Map<string, TextBlock>>();

/** Sets a text, or finds it as it was set before. */
export function setText(request: TextRequest, faces: Typefaces): TextBlock {
  // What the text does not depend on may not make it look like another one.
  const { sizing, curve } = request;
  const free = sizing.mode === 'natural' && !curve;
  const flat = free || (sizing.mode === 'width' && !curve);
  const plain: TextRequest = {
    ...request,
    width: free ? 0 : request.width,
    height: flat ? 0 : request.height,
  };
  const key = JSON.stringify(plain);
  let known = texts.get(faces);
  if (!known) {
    known = new Map();
    texts.set(faces, known);
  }
  let block = known.get(key);
  if (block) known.delete(key);
  else block = layOutText(plain, faces);
  known.set(key, block);
  if (known.size > MOST_TEXTS) known.delete(known.keys().next().value as string);
  return block;
}

/** An object with the decisions of the layout written into it. */
export function patched<T extends Leaf>(object: T, patch: Patch): T {
  const { place, line, text, style, sizing, fill, hidden } = patch;
  const out = { ...object, place, ...(hidden && { hidden }) } as Leaf;
  if (out.kind === 'art') {
    return { ...out, ...(line !== undefined && { line }) } as T;
  }
  if (out.kind === 'shape') return { ...out, ...(fill && { fill }) } as T;
  if (out.kind !== 'text') return out as T;
  const { curve, ...straight } = out;
  const bent = 'curve' in patch ? patch.curve : curve;
  return {
    ...straight,
    ...(bent && { curve: bent }),
    ...(text !== undefined && { text }),
    ...(sizing && { sizing }),
    ...(fill && { fill }),
    ...(style && { style: { ...out.style, ...style } }),
  } as T;
}

/**
 * The box of a text that decides its own size. It grows away from the edge
 * its lines start at, in its own directions, however it is turned.
 */
export function hugged({ place, sizing, style, curve }: TextObject, block: TextBlock): Placement {
  if (curve || block.lines.length === 0) return place;
  if (sizing.mode !== 'natural' && sizing.mode !== 'width') return place;
  const width = sizing.mode === 'natural' ? block.width : place.width;
  const { height } = block;
  if (width === place.width && height === place.height) return place;
  const side = style.align === 'centre' ? 0 : (style.align === 'end') !== block.rtl ? 1 : -1;
  const [dx, dy] = [(side * (place.width - width)) / 2, (height - place.height) / 2];
  const [a, b, c, d] = matrixOf(place);
  return {
    ...place,
    x: place.x + a * dx + c * dy,
    y: place.y + b * dx + d * dy,
    width,
    height,
  };
}

/** The last bits of a frame differ after it was scaled. That is not another artwork. */
const even = (value: number) => Math.round(value * 1e4) / 1e4;

/** What has to be drawn for an artwork. Where it is, how it is turned and its colours are not in it. */
export function requestOf(object: ArtObject, doc: Pick<Doc, 'range' | 'motion'>): ArtRequest {
  const { family, form, params, by, colours, mappings, reading, seed, line, place } = object;
  const scale = ART_UNIT / line;
  const count = colours.kind === 'ramp' ? colours.steps : colours.colours.length;
  const inks: InkPlan =
    by === 'one'
      ? { by, steps: 1, ramp: false }
      : { by, steps: Math.max(1, count), ramp: colours.kind === 'ramp' };
  const used = mappings.filter(({ off }) => !off);
  const range = object.range ?? doc.range;
  const moment = momentOf(doc, range);
  const short = Math.min(place.width, place.height);
  const offset =
    object.offset === 'place'
      ? {
          x: even((place.x - place.width / 2) / short),
          y: even((place.y - place.height / 2) / short),
        }
      : object.offset;
  return {
    family,
    form,
    params,
    inks,
    reading,
    seed,
    range,
    box: { x: 0, y: 0, width: even(place.width * scale), height: even(place.height * scale) },
    unit: ART_UNIT,
    ...(used.length > 0 && { mappings: used }),
    ...(offset && { offset }),
    ...(moment && { moment }),
  };
}

/** The moment that a document stands still at, in the times of an artwork's own passage. */
function momentOf({ range, motion }: Pick<Doc, 'range' | 'motion'>, own: Range): Moment | null {
  if (!motion || motion.still === null) return null;
  const { how, length, depth, easing, still } = motion;
  const span = range.to - range.from;
  const at = (range.from + drawnAt(motion, still) * span - own.from) / (own.to - own.from);
  // The end of a build-up is the whole drawing.
  if (how === 'build' && at >= 1) return null;
  // There and back, the drawing goes by twice as fast.
  const rate = motion.direction === 'both' ? 2 : 1;
  const seconds = ((motion.seconds ?? 0) * (own.to - own.from)) / span / rate;
  return {
    ...{ how, at: Math.max(0, Math.min(1, at)), length, depth, easing },
    ...(how === 'pulse' && seconds > 0 && { seconds }),
  };
}

/**
 * Turns a document into something to draw. It asks nothing of the screen,
 * never waits and never draws artwork itself: what is not there yet is listed.
 */
export function evaluate(doc: Doc, resources: Resources): Evaluated {
  const { faces } = resources;
  const { page, palette } = doc;
  const map = doc.sound && resources.sound(doc.sound.id);
  const fields = fieldsOf(doc.details, map, doc.range, doc.sound?.name);
  const filled = (text: string) => fillIn(text, fields);
  /** Texts the layout wanted to measure without having their font. It may have left them out. */
  const unmeasured = new Set<string>();
  const set: SetText = (object, { text, style, sizing, width, height }) => {
    const look = { ...object.style, ...style };
    const words = filled(text ?? object.text);
    const block = setText({ text: words, style: look, sizing, width, height }, faces);
    if (block.lines.length === 0 && faces.cuts(look, words).length === 0) unmeasured.add(object.id);
    return block;
  };

  const leaves = leavesOf(doc.objects);
  // Objects placed by hand keep their room in the layout, or the whole sheet
  // would shift the moment one is dragged. What it decides about them is not used.
  const arranged = arrange(doc, leaves, set, filled);
  const objects = new Map<string, Leaf>();
  const blocks = new Map<string, TextBlock>();
  const notices: Notice[] = [];
  for (const leaf of leaves) {
    const patch = leaf.auto ? arranged.get(leaf.id) : undefined;
    let object = patch ? patched(leaf, patch) : leaf;
    if (object.kind === 'text') {
      const { style, sizing, curve, place } = object;
      const { width, height } = place;
      const text = filled(object.text);
      const block = setText({ text, style, sizing, width, height, curve }, faces);
      blocks.set(object.id, block);
      object = { ...object, place: hugged(object, block) };
    }
    objects.set(object.id, object);
  }

  const art = new Map<string, ArtWanted>();
  const missing: ArtWanted[] = [];
  const under = isGradient(doc.ground) || doc.ground === 'none' ? 'paper' : doc.ground;
  const paper = resolveColour(under, palette).hex;
  const context: Context = { doc, resources, blocks, art, missing, notices, paper, filled };
  const nodes = (list: readonly DocObject[]): SceneNode[] =>
    list.flatMap((object) => {
      if (object.hidden) return [];
      if (object.kind !== 'group') {
        const leaf = objects.get(object.id) as Leaf;
        if (leaf.hidden) return [];
        if (outside(leaf.place, doc)) notices.push({ id: leaf.id, kind: 'outside', detail: '' });
        return leafNodes(leaf, context);
      }
      const { id, opacity, blend, masked } = object;
      const plain = opacity >= 1 && blend === 'normal' && !masked;
      if (plain) return nodes(object.children);
      const [first, ...rest] = object.children;
      const mask = masked && first ? nodes([{ ...first, hidden: false }]) : null;
      const children = nodes(mask ? rest : object.children);
      const name = object.name ?? 'Group';
      return children.length
        ? [{ kind: 'branch', id, name, alpha: opacity, blend, mask, children }]
        : [];
    });
  const drawn = nodes(doc.objects);
  for (const id of unmeasured) {
    const text = objects.get(id);
    if (text?.kind !== 'text' || notices.some((one) => one.kind === 'font' && one.id === id)) {
      continue;
    }
    notices.push({ id, kind: 'font', detail: text.style.font });
  }
  const { bleed } = page;
  const sheet: Matrix = [1, 0, 0, 1, -bleed, -bleed];
  const size = { width: page.width + bleed * 2, height: page.height + bleed * 2 };
  return {
    scene: {
      title: doc.name,
      width: page.width,
      height: page.height,
      bleed,
      nodes: drawn,
      ground: fillOf(doc.ground, palette, size.width, size.height, sheet),
    },
    objects,
    arranged,
    blocks,
    art,
    missing,
    notices,
  };
}

interface Context {
  doc: Doc;
  resources: Resources;
  blocks: ReadonlyMap<string, TextBlock>;
  art: Map<string, ArtWanted>;
  missing: ArtWanted[];
  notices: Notice[];
  paper: string;
  filled(text: string): string;
}

function leafNodes(object: Leaf, context: Context): SceneNode[] {
  switch (object.kind) {
    case 'art':
      return artNodes(object, context);
    case 'text':
      return textNodes(object, context);
    case 'shape':
      return shapeNodes(object, context);
    case 'image':
      return [
        {
          kind: 'picture',
          id: object.id,
          name: object.name ?? 'Picture',
          matrix: matrixOf(object.place),
          width: object.place.width,
          height: object.place.height,
          asset: object.asset,
          treatment: object.treatment,
          hex: resolveColour(object.colour, context.doc.palette).hex,
          picture: pictureBox(object),
          alpha: object.opacity,
          blend: object.blend,
        },
      ];
    case 'texture': {
      const { id, texture, grain, amount, seed, opacity, blend, place } = object;
      const { hex, alpha } = resolveColour(object.colour, context.doc.palette);
      const { width, height } = place;
      return [
        {
          ...{ kind: 'texture', id, name: object.name ?? 'Texture', matrix: matrixOf(place) },
          ...{ width, height, texture, grain, amount, seed, hex, alpha: alpha * opacity, blend },
        },
      ];
    }
  }
}

function artNodes(object: ArtObject, context: Context): SceneNode[] {
  const { doc, resources, paper } = context;
  const { palette } = doc;
  const { id, colours, place, opacity } = object;
  const sound = object.sound ?? doc.sound?.id;
  if (sound === undefined || !resources.sound(sound)) {
    context.notices.push({ id, kind: 'sound', detail: sound ?? '' });
    return [];
  }
  const request = requestOf(object, doc);
  const wanted: ArtWanted = { id, sound, request, key: `${sound} ${JSON.stringify(request)}` };
  context.art.set(id, wanted);
  let drawn: DrawnArt | undefined;
  const layers = resources.art(wanted.key);
  if (layers) {
    drawn = { layers, box: request.box };
    if (layers.length === 0) context.notices.push({ id, kind: 'empty', detail: '' });
  } else {
    context.missing.push(wanted);
    drawn = resources.earlier?.(id);
  }
  if (!drawn) return [];

  const list: readonly Resolved[] =
    colours.kind === 'ramp'
      ? rampColours(colours.stops, colours.steps, palette)
      : colours.colours.map((colour) => resolveColour(colour, palette));
  const slip = ((object.slip ?? 0) / object.line) * ART_UNIT;
  const inks = drawn.layers.map((layer): Ink => {
    const { hex, alpha } = list[layer.ink % list.length] as Resolved;
    // A blend chosen for the object takes the place of what each ink would do by itself.
    let blend: Blend = object.blend;
    if (blend === 'normal' && object.overprint) blend = overprint(hex, paper);
    // Inks slip in different directions, and the first one is what they slip from.
    const angle = layer.ink * 2.4 - 1.9;
    const off = layer.ink === 0 ? 0 : slip;
    return {
      ...{ layer, hex, blend, alpha: alpha * (layer.alpha ?? 1) * opacity },
      ...{ dx: off * Math.cos(angle), dy: off * Math.sin(angle) },
    };
  });
  // Artwork for another frame is stretched into this one until its own is there.
  const { box } = drawn;
  const scale: Matrix = [place.width / box.width, 0, 0, place.height / box.height, 0, 0];
  const matrix = times(matrixOf(place), scale);
  return [{ kind: 'art', id, name: object.name ?? 'Artwork', matrix, frame: box, inks }];
}

function textNodes(object: TextObject, context: Context): SceneNode[] {
  const { id, place, style } = object;
  const block = context.blocks.get(id) as TextBlock;
  const words = context.filled(object.text).trim();
  if (!words) return [];
  if (block.lines.length === 0) {
    context.notices.push({ id, kind: 'font', detail: style.font });
    return [];
  }
  if (block.overflows) context.notices.push({ id, kind: 'overflows', detail: '' });
  if (block.missing) {
    context.notices.push({ id, kind: 'characters', detail: [...new Set(block.missing)].join('') });
  }
  const { width, height } = place;
  const { doc } = context;
  const lined = object.stroke !== 'none' && object.strokeWidth > 0;
  const unity = (object.joined ?? runsOn(words)) ? 'words' : 'letters';
  return pathNodes(object, object.name ?? words.replace(/\s+/g, ' '), {
    outline: textOutline(block, lined ? unity : 'none'),
    evenOdd: false,
    fill: fillOf(object.fill, doc.palette, width, height),
    dash: [],
    cap: 'butt',
    palette: doc.palette,
  });
}

function shapeNodes(object: ShapeObject, context: Context): SceneNode[] {
  const { id, place, shape, strokeWidth, dash } = object;
  const { width, height } = place;
  const { palette } = context.doc;
  const outline = shapeOutline(object, width, height);
  if (outline.length === 0) {
    context.notices.push({ id, kind: 'outline', detail: '' });
    return [];
  }
  return pathNodes(object, object.name ?? SHAPE_NAMES[shape], {
    outline,
    evenOdd: object.evenOdd ?? false,
    // A line has no inside.
    fill: shape === 'line' ? null : fillOf(object.fill, palette, width, height),
    dash: (dash ?? []).map((part) => part * strokeWidth),
    cap: object.cap ?? 'butt',
    palette,
  });
}

const SHAPE_NAMES: Record<ShapeObject['shape'], string> = {
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  line: 'Line',
  polygon: 'Polygon',
  star: 'Star',
  arc: 'Arc',
  path: 'Shape',
};

function pathNodes(
  { id, place, opacity, blend, stroke: line, strokeWidth }: TextObject | ShapeObject,
  name: string,
  look: Pick<PathNode, 'outline' | 'evenOdd' | 'fill'> & {
    dash: readonly number[];
    cap: 'butt' | 'round' | 'square';
    palette: Palette;
  },
): SceneNode[] {
  const { outline, evenOdd, fill, dash, cap, palette } = look;
  const paint = strokeWidth > 0 ? fillOf(line, palette, place.width, place.height) : null;
  if (!fill && !paint) return [];
  const stroke = paint && { fill: paint, width: strokeWidth, dash, cap };
  const matrix = matrixOf(place);
  const node: PathNode = {
    ...{ kind: 'path', id, name, matrix, outline, evenOdd, fill, stroke },
    ...{ alpha: opacity, blend },
  };
  if (!fill || !stroke || (opacity >= 1 && blend === 'normal')) return [node];
  // Fill and stroke overlap, so they are put together before they are seen through.
  const children = [{ ...node, alpha: 1, blend: 'normal' as const }];
  return [{ kind: 'branch', id, name, alpha: opacity, blend, mask: null, children }];
}

/** A paint laid over a box. `outer` leads from that box to the coordinates it is used in. */
export function fillOf(
  paint: Paint,
  palette: Palette,
  width: number,
  height: number,
  outer?: Matrix,
): Fill | null {
  if (paint === 'none') return null;
  if (!isGradient(paint)) return { type: 'solid', ...resolveColour(paint, palette) };
  const stops = expandStops(paint.stops, palette);
  const [only] = stops;
  if (!only) return null;
  if (stops.length === 1) return { type: 'solid', hex: only.hex, alpha: only.alpha };
  const [cx, cy] = [width / 2, height / 2];
  const angle = (paint.angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  let matrix: Matrix;
  if (paint.type === 'linear') {
    // Long enough for its ends to touch the corners, whatever the angle.
    const reach = Math.abs(width * cos) + Math.abs(height * sin);
    const [dx, dy] = [cos * reach, sin * reach];
    matrix = [dx, dy, -dy, dx, cx - dx / 2, cy - dy / 2];
  } else {
    // An ellipse through the corners.
    matrix = [width * Math.SQRT1_2, 0, 0, height * Math.SQRT1_2, cx, cy];
  }
  return { type: paint.type, matrix: outer ? times(outer, matrix) : matrix, stops };
}

/** Where the whole picture lies when its frame shows part of it. */
function pictureBox({ place, natural, fit, focus, zoom }: ImageObject): Box {
  const across = place.width / Math.max(1, natural.width);
  const down = place.height / Math.max(1, natural.height);
  const scale = (fit === 'contain' ? Math.min : Math.max)(across, down) * zoom;
  const width = fit === 'stretch' ? place.width * zoom : natural.width * scale;
  const height = fit === 'stretch' ? place.height * zoom : natural.height * scale;
  return {
    x: (place.width - width) * focus.x,
    y: (place.height - height) * focus.y,
    width,
    height,
  };
}

/** Whether none of a box is on the sheet or in its bleed. */
function outside(place: Placement, { page }: Doc): boolean {
  const [a, b, c, d] = matrixOf(place);
  const across = (Math.abs(a) * place.width + Math.abs(c) * place.height) / 2;
  const down = (Math.abs(b) * place.width + Math.abs(d) * place.height) / 2;
  const { width, height, bleed } = page;
  return (
    place.x + across < -bleed ||
    place.x - across > width + bleed ||
    place.y + down < -bleed ||
    place.y - down > height + bleed
  );
}
