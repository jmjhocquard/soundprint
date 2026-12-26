/**
 * The document: plain JSON, and the only thing that is edited, undone, saved,
 * copied and exported. Lengths are millimetres. Nothing about the screen or
 * the selection is in it. `docs/decisions/0001` says why it looks like this.
 */

import type { FamilyId } from '../art/families.ts';
import type { InkMode } from '../art/inks.ts';
import type { Mapping } from '../art/mapping.ts';
import type { EasingId, MotionId } from '../art/moment.ts';
import type { Range, Reading } from '../art/passage.ts';
import type { Params } from '../art/types.ts';
import type { Home, Pins, Placement } from './page.ts';

export const DOC_VERSION = 2;

/** `paper`, `ink1` to `ink8`, or a literal `#rrggbb` or `#rrggbbaa`. */
export type Colour = string;

export interface Stop {
  /** 0 to 1. */
  at: number;
  colour: Colour;
}

export interface Gradient {
  type: 'linear' | 'radial';
  /** Clockwise in degrees. 0 runs from left to right. */
  angle: number;
  stops: readonly Stop[];
}

export type Paint = 'none' | Colour | Gradient;

export const BLENDS = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const;
export type Blend = (typeof BLENDS)[number];

export type LengthUnit = 'mm' | 'cm' | 'in' | 'px';

export interface Page {
  /** The trimmed sheet, in millimetres. A pixel is 25.4 / 96 of one. */
  width: number;
  height: number;
  /** Only how lengths are shown. */
  unit: LengthUnit;
  /** The format it was chosen from, or `custom`. */
  format: string;
  margin: number;
  /** Extra picture outside the trimmed edge. */
  bleed: number;
  /** Distance from the edge inside which nothing important should be. */
  safe: number;
}

export interface Grid {
  columns: number;
  rows: number;
  gutter: number;
  /** Distance between baselines. 0 is off. */
  baseline: number;
  shown: boolean;
}

export interface Guides {
  /** Positions of upright and level guides. */
  across: readonly number[];
  down: readonly number[];
  home?: Home | undefined;
}

export interface Palette {
  /** The one it was chosen from, or `custom`. */
  id: string;
  paper: string;
  /** Main ink first, 1 to 8 of them. */
  inks: readonly string[];
}

/** What the words of a sheet are filled in from. */
export const DETAIL_FIELDS = [
  { id: 'title', name: 'Title' },
  { id: 'artist', name: 'Artist' },
  { id: 'album', name: 'Album' },
  { id: 'note', name: 'Note' },
  { id: 'label', name: 'Record label' },
  { id: 'catalogue', name: 'Catalogue number' },
  { id: 'date', name: 'Date' },
  { id: 'credits', name: 'Credits' },
] as const;
export type DetailField = (typeof DETAIL_FIELDS)[number]['id'];
export type Details = Partial<Record<DetailField, string>>;

/** How an object takes part in a layout. */
export type Role = 'art' | 'title' | 'artist' | 'note' | 'fact' | 'panel' | 'frame';

/**
 * What the layout had written into an object when a page change took it out,
 * so that going back can take it back. Null is a setting it did not have.
 */
export interface Given {
  was: Readonly<Record<string, unknown>>;
  put: Readonly<Record<string, unknown>>;
}
export type ObjectHome = Home & { given?: Given | undefined };

interface Base {
  id: string;
  /** Given by a person. Without one, the layer list describes the object. */
  name?: string | undefined;
  role?: Role | undefined;
  /** Came with a preset of a person's own, and goes with it when another one is used. */
  brought?: boolean | undefined;
  place: Placement;
  /** Placed by the layout. `place` is then only where it was before. */
  auto?: boolean | undefined;
  home?: ObjectHome | undefined;
  pins?: Pins | undefined;
  hidden?: boolean | undefined;
  locked?: boolean | undefined;
  /** 0 to 1. */
  opacity: number;
  blend: Blend;
}

/** One colour per ink, or a gradient cut into steps. */
export type ArtColours =
  | { kind: 'inks'; colours: readonly Colour[] }
  | { kind: 'ramp'; stops: readonly Stop[]; steps: number };

export interface ArtObject extends Base {
  kind: 'art';
  family: FamilyId;
  form: string;
  params: Params;
  /** What decides the colour of a mark. */
  by: InkMode;
  colours: ArtColours;
  mappings: readonly Mapping[];
  reading: Reading;
  seed: number;
  /** Left out, the document's own passage. */
  range?: Range | undefined;
  /** Left out, the document's own sound. */
  sound?: string | undefined;
  /** A thousandth of a sheet in 1.x. Line weights and the smallest gaps come from it. */
  line: number;
  /** Inks mix with what is under them, unless they would vanish in the paper. */
  overprint: boolean;
  /** Each ink after the first is printed this far off, as on a badly set press. */
  slip?: number | undefined;
  /** Parameters that variations leave alone. */
  held?: readonly string[] | undefined;
  /**
   * See `ArtInput.offset`. `place` is wherever the layout puts it, as in 1.x.
   * It becomes numbers when the artwork is taken out of the layout.
   */
  offset?: 'place' | { x: number; y: number } | undefined;
}

export type TextCase = 'typed' | 'upper' | 'lower' | 'title';
export type Align = 'start' | 'centre' | 'end' | 'justify';

export interface TextStyle {
  /** A family of the library, or `local:` and the name of an imported one. */
  font: string;
  italic: boolean;
  /** Positions on the axes of a variable font. A static one goes by `wght` alone. */
  axes: Readonly<Record<string, number>>;
  /** Type size. Ignored where the text is fitted to its box. */
  size: number;
  /** In ems, as is everything below. */
  tracking: number;
  leading: number;
  /** Extra space between paragraphs. */
  paragraph: number;
  case: TextCase;
  align: Align;
  /** OpenType features by tag. */
  features: Readonly<Record<string, number>>;
}

/** How a text and its box depend on each other. */
export type Sizing =
  /** The box follows the text. Lines break only where they were typed. */
  | { mode: 'natural' }
  /** Wraps in the width of the box, which grows downwards. */
  | { mode: 'width'; even?: boolean | undefined; lines?: number | undefined }
  /** Wraps in the box and stays inside it. */
  | { mode: 'box'; down: 'start' | 'centre' | 'end'; overflow: 'show' | 'cut' }
  /**
   * As large as fits, on at most so many lines, or on just as many. `even` puts all
   * lines at the same distance, where each otherwise stands as close as its letters
   * allow, and takes another line only when it is well worth it. `careful` breaks a
   * long word as its script wants it. Texts of 2.0 have it not, and are broken in the
   * middle with a hyphen, whatever they are written in.
   */
  | {
      mode: 'fit';
      lines: number;
      exact?: boolean | undefined;
      even?: boolean | undefined;
      careful?: boolean | undefined;
    };

export type Curve =
  /** Around the ellipse of the box. `at` is where the middle of the text is, in degrees from the top. */
  | { kind: 'circle'; at: number; inside: boolean; lift?: number | undefined }
  /**
   * Along a line, written as absolute M, L, Q, C and Z in a box of 1000 by 1000, which the
   * placement stretches. `at` is where the middle of the text is, from 0 to 1.
   */
  | { kind: 'path'; path: string; at: number; inside: boolean; lift?: number | undefined }
  /** Bent up or down, -100 to 100. `lift`, in the others, is how far off the line, in ems. */
  | { kind: 'arc'; bend: number };

export interface TextObject extends Base {
  kind: 'text';
  /** May hold `{title}`, `{length}` and other fields. */
  text: string;
  style: TextStyle;
  sizing: Sizing;
  curve?: Curve | undefined;
  fill: Paint;
  stroke: Paint;
  strokeWidth: number;
  /** Letters that touch share one outline. When missing, it depends on the script. */
  joined?: boolean | undefined;
}

export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'polygon' | 'star' | 'arc' | 'path';

export interface ShapeObject extends Base {
  kind: 'shape';
  shape: ShapeKind;
  /** Corner radius of a rectangle. */
  corner?: number | undefined;
  /** Corners of a polygon or points of a star. */
  points?: number | undefined;
  /** Inner radius of a star, or degrees an arc sweeps over. */
  inner?: number | undefined;
  /** Absolute M, L, Q, C and Z in a box of 1000 by 1000, which the placement stretches. */
  path?: string | undefined;
  evenOdd?: boolean | undefined;
  fill: Paint;
  stroke: Paint;
  strokeWidth: number;
  /** In stroke widths. */
  dash?: readonly number[] | undefined;
  cap?: 'butt' | 'round' | 'square' | undefined;
}

export interface ImageObject extends Base {
  kind: 'image';
  /** Pictures are kept apart from the document, under this name. */
  asset: string;
  /** Pixels of the original. */
  natural: { width: number; height: number };
  fit: 'cover' | 'contain' | 'stretch';
  /** Where the picture sits when it does not fill its frame exactly. 0 to 1, a half is centred. */
  focus: { x: number; y: number };
  zoom: number;
  /** Printed in one colour on a screen, or as it is. */
  treatment: 'none' | 'grey' | 'duotone' | 'halftone' | 'dither';
  colour: Colour;
}

export const TEXTURES = ['paper', 'grain', 'fibres', 'speckle', 'copy', 'screen'] as const;
export type TextureKind = (typeof TEXTURES)[number];

/** Procedural surface, the same for the same seed at every resolution. */
export interface TextureObject extends Base {
  kind: 'texture';
  texture: TextureKind;
  /** Size of its grain in millimetres. */
  grain: number;
  /** 0 to 1. */
  amount: number;
  seed: number;
  colour: Colour;
}

export interface GroupObject extends Base {
  kind: 'group';
  /** Back to front, in page coordinates like everything else. */
  children: readonly DocObject[];
  /** The first child is not printed. The others show only inside it. */
  masked?: boolean | undefined;
}

export type DocObject =
  ArtObject | TextObject | ShapeObject | ImageObject | TextureObject | GroupObject;
export type Leaf = Exclude<DocObject, GroupObject>;

export interface LayoutChoice {
  id: string;
  /** Size of the title, as a share of the largest that fits. */
  title: number;
  /** Type size of the small lines, as a share of the page's short side. */
  caption: number;
  /** Size of the artist, in sizes of the small lines. Sheets of 1.x have none: there it is one of them. */
  artist?: number | undefined;
  /**
   * 2 since 2.0, whose proportions keep a long title large and its lines at one
   * distance. 3 since 2.1, which breaks every script in its own way and keeps the
   * tails of letters on low sheets. Sheets of 1.x have none. All stay as they were printed.
   */
  rules?: number | undefined;
}

/** What may differ from one sheet of a series to the next. Everything else is held in common. */
export const VARIES = [
  { id: 'palette', name: 'Colours', hint: 'Other palettes of the same group.' },
  { id: 'layout', name: 'Layout', hint: 'Other layouts of the same kind.' },
  { id: 'type', name: 'Typefaces', hint: 'Another pair of fonts for each sheet.' },
  { id: 'family', name: 'Artwork', hint: 'Another family of drawings for each sheet.' },
  { id: 'form', name: 'Form', hint: 'Other forms of the same family.' },
  { id: 'params', name: 'Settings', hint: 'The sliders of the artwork move a little.' },
  { id: 'seed', name: 'Chance', hint: 'For drawings that scatter their marks.' },
] as const;
export type Vary = (typeof VARIES)[number]['id'];

/** One sheet of a series: what it does not share with the document it belongs to. */
export interface SeriesSheet {
  id: string;
  sound: { id: string; name: string };
  /** Its own words. What is missing comes from the document or the name of the sound. */
  details: Details;
  /** Everything that varies follows from this number, never from the place in the list. */
  turn: number;
}

export interface Series {
  vary: readonly Vary[];
  sheets: readonly SeriesSheet[];
}

/** Which way the drawing goes while the sound goes forward. */
export type Direction = 'forward' | 'back' | 'both';

/** How the artwork goes with its sound while it plays. */
export interface Motion {
  how: MotionId;
  /** How long a mark takes to come and go, as a share of the passage. */
  length: number;
  /** How far what is not heard goes away, 0 to 1. */
  depth: number;
  easing: EasingId;
  direction: Direction;
  /** Where in the drawing it starts, 0 to 1. */
  phase: number;
  /** A moment that was kept, 0 to 1 through the passage. Null shows the whole drawing. */
  still: number | null;
  /**
   * How many seconds the whole passage takes to go by, where that is not its own
   * length, as in a film that is shorter. It belongs to a showing, not to the
   * document, and is never read from a file.
   */
  seconds?: number;
}

export interface Doc {
  version: typeof DOC_VERSION;
  name: string;
  page: Page;
  palette: Palette;
  /** What lies under everything. */
  ground: Paint;
  details: Details;
  /** Name of the document's sound, and the part of it that is drawn. */
  sound: { id: string; name: string } | null;
  range: Range;
  /** Places every object that is `auto`. */
  layout: LayoutChoice | null;
  grid: Grid;
  guides: Guides;
  /** Back to front. */
  objects: readonly DocObject[];
  motion?: Motion | undefined;
  /** The document is the pattern of these sheets. */
  series?: Series | undefined;
}
