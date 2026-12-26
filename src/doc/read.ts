/**
 * Reads documents that come from outside: files, links, the clipboard, an
 * older visit. Nothing in them is trusted. Whatever is not understood is left
 * out or replaced and listed, so the rest can still be opened, and what comes
 * out is always a document the rest of the app can draw.
 *
 * It never throws, and a document the app wrote itself comes back unchanged.
 */

import { ALL_FAMILIES } from '../art/families.ts';
import { FEATURE_IDS } from '../art/features.ts';
import { type InkMode, MOST_STEPS } from '../art/inks.ts';
import type { Mapping } from '../art/mapping.ts';
import { isMarkTarget } from '../art/marks.ts';
import { EASINGS, MOTIONS } from '../art/moment.ts';
import type { Range, Reading } from '../art/passage.ts';
import { INK_MODES, isLive, type Params } from '../art/types.ts';
import { readPath } from '../scene/outline.ts';
import { isColour, isHex } from './colour.ts';
import { layoutOf } from './layouts.ts';
import { DIRECTIONS, PLAIN_MOTION } from './motion.ts';
import type { Geometry, Home, PageSize, Pin, Pins, Placement } from './page.ts';
import {
  type Align,
  type ArtColours,
  type ArtObject,
  BLENDS,
  type Colour,
  type Curve,
  DETAIL_FIELDS,
  type Details,
  DOC_VERSION,
  type Doc,
  type DocObject,
  type Given,
  type ImageObject,
  type LengthUnit,
  type Motion,
  type Page,
  type Paint,
  type Palette,
  type Role,
  type Series,
  type SeriesSheet,
  type ShapeKind,
  type ShapeObject,
  type Sizing,
  type Stop,
  TEXTURES,
  type TextCase,
  type TextObject,
  type TextStyle,
  type TextureObject,
  VARIES,
} from './types.ts';

export const LIMITS = {
  /** Characters of a document as JSON. */
  json: 8_000_000,
  objects: 1000,
  depth: 12,
  text: 10_000,
  line: 500,
  path: 200_000,
  /** Millimetres. The longest pixel format, 3840, is 1016. */
  page: { least: 5, most: 10_000, ratio: 20 },
  /** How far from the sheet anything may be, and how large. */
  length: 100_000,
  /** Line units along an artwork. A sheet is about 1000 wide. */
  units: 25_000,
  /** Sheets of a series. */
  sheets: 200,
  notes: 200,
} as const;

export interface ReadNote {
  /** Where in the document, such as `objects.2.fill`. */
  path: string;
  /** For a person to read. */
  text: string;
}

/** What a layout may decide about an object besides its place. */
const GIVEN: readonly string[] = [
  ...['text', 'style', 'sizing', 'curve', 'fill', 'hidden', 'offset', 'line'],
];

const pick = (from: Raw, keys: readonly string[]) =>
  Object.fromEntries(keys.map((key) => [key, from[key]]));

export type ReadResult =
  | { ok: true; doc: Doc; notes: readonly ReadNote[] }
  | { ok: false; reason: 'not-json' | 'too-large' | 'not-a-document' | 'newer' | 'older' };

type Raw = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Turns -0 into 0, which would not survive being saved. */
const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value)) + 0;

export function readDocText(text: string): ReadResult {
  if (text.length > LIMITS.json) return { ok: false, reason: 'too-large' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'not-json' };
  }
  return readDoc(raw);
}

export function readDoc(raw: unknown): ReadResult {
  if (!isRecord(raw)) return { ok: false, reason: 'not-a-document' };
  const { version } = raw;
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    return { ok: false, reason: 'not-a-document' };
  }
  if (version > DOC_VERSION) return { ok: false, reason: 'newer' };
  if (version < DOC_VERSION) return { ok: false, reason: 'older' };
  if (!isRecord(raw.page) || !Array.isArray(raw.objects)) {
    return { ok: false, reason: 'not-a-document' };
  }
  const reader = new DocReader();
  const doc = reader.doc(new Fields(raw, '', reader));
  return { ok: true, doc, notes: reader.notes };
}

/** One object of the file: reads its fields by name and remembers which nobody asked for. */
class Fields {
  readonly #raw: Raw;
  readonly #asked = new Set<string>();
  readonly path: string;
  readonly #notes: DocReader;

  constructor(raw: Raw, path: string, notes: DocReader) {
    this.#raw = raw;
    this.path = path;
    this.#notes = notes;
  }

  at(key: string): string {
    return this.path ? `${this.path}.${key}` : key;
  }

  note(key: string, text: string): void {
    this.#notes.note(this.at(key), text);
  }

  get(key: string): unknown {
    this.#asked.add(key);
    return Object.hasOwn(this.#raw, key) ? this.#raw[key] : undefined;
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  keys(): string[] {
    return Object.keys(this.#raw);
  }

  all(): Raw {
    return this.#raw;
  }

  /** To be called when everything has been read. */
  done(): void {
    const extra = this.keys().filter((key) => !this.#asked.has(key));
    if (extra.length > 0) {
      const names = extra.slice(0, 3).map((key) => key.slice(0, 40));
      this.note(names[0] as string, `Unknown, left out${extra.length > 1 ? ' with others' : ''}.`);
    }
  }

  number(key: string, low: number, high: number, otherwise: number): number {
    const value = this.get(key);
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      this.note(key, 'Not a number. The usual value is used.');
      return otherwise;
    }
    if (value < low || value > high) this.note(key, `Moved into ${low} to ${high}.`);
    return clamp(value, low, high);
  }

  whole(key: string, low: number, high: number, otherwise: number): number {
    const value = this.number(key, low, high, otherwise);
    if (!Number.isInteger(value)) this.note(key, 'Rounded.');
    return Math.round(value);
  }

  boolean(key: string, otherwise = false): boolean {
    const value = this.get(key);
    if (typeof value === 'boolean') return value;
    this.note(key, 'Neither on nor off. The usual value is used.');
    return otherwise;
  }

  text(key: string, longest: number, otherwise = ''): string {
    const value = this.get(key);
    if (typeof value !== 'string') {
      this.note(key, 'Not text.');
      return otherwise;
    }
    const clean = tidy(value).slice(0, longest).replace(HALVES, '');
    if (clean !== value) this.note(key, 'Shortened, or characters left out that cannot be shown.');
    return clean;
  }

  choice<T extends string>(key: string, options: readonly T[], otherwise: T): T {
    const value = this.get(key);
    const found = options.find((option) => option === value);
    if (found !== undefined) return found;
    this.note(key, 'Unknown choice. The usual one is used.');
    return otherwise;
  }

  /** A field that may be missing. Nothing is noted when it is. */
  maybe<T>(key: string, read: () => T): T | undefined {
    return this.has(key) ? read() : undefined;
  }

  record(key: string): Fields {
    const value = this.get(key);
    if (isRecord(value)) return new Fields(value, this.at(key), this.#notes);
    this.note(key, 'Missing or damaged. The usual values are used.');
    // Reads as empty without a note for every field in it.
    return new Fields({}, this.at(key), SILENT);
  }

  /** The members of a list, at most so many. */
  list(key: string, most: number): readonly unknown[] {
    const value = this.get(key);
    if (!Array.isArray(value)) {
      this.note(key, 'Not a list.');
      return [];
    }
    if (value.length > most) this.note(key, `Only the first ${most} are kept.`);
    // A list may have holes, which `map` would leave as they are.
    return Array.from(value.slice(0, most));
  }

  numbers(key: string, most: number, low: number, high: number): number[] {
    return this.list(key, most).flatMap((value, i) => {
      if (typeof value === 'number' && value >= low && value <= high) return [value + 0];
      this.note(`${key}.${i}`, 'Left out: not a usable number.');
      return [];
    });
  }

  /** Two numbers in order. */
  span(key: string, ordered: boolean): readonly [number, number] {
    const [a, b, more] = this.numbers(key, 3, 0, 1);
    if (a === undefined || b === undefined || more !== undefined || (ordered && b < a)) {
      this.note(key, 'Not a range from 0 to 1. All of it is used.');
      return [0, 1];
    }
    return [a, b];
  }
}

/** One half of a character that takes two. */
const HALVES = /\p{Surrogate}/gu;

/** Without the characters that XML and PDF cannot hold. */
const tidy = (text: string): string =>
  // biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is looked for.
  text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]/g, '');

const UNITS: readonly LengthUnit[] = ['mm', 'cm', 'in', 'px'];
const ROLES: readonly Role[] = ['art', 'title', 'artist', 'note', 'fact', 'panel', 'frame'];
const PINS: readonly Pin[] = ['start', 'middle', 'end', 'both'];
const CASES: readonly TextCase[] = ['typed', 'upper', 'lower', 'title'];
const ALIGNS: readonly Align[] = ['start', 'centre', 'end', 'justify'];
const SHAPES: readonly ShapeKind[] = [
  ...(['rect', 'ellipse', 'line', 'polygon', 'star', 'arc', 'path'] as const),
];
const INK_BY: readonly InkMode[] = [...INK_MODES.map(({ id }) => id), 'time', ...FEATURE_IDS];

class DocReader {
  readonly notes: ReadNote[] = [];
  readonly #ids = new Set<string>();
  #count = 0;
  #page: Page = { width: 0, height: 0, unit: 'mm', format: '', margin: 0, bleed: 0, safe: 0 };

  note(path: string, text: string): void {
    if (this.notes.length < LIMITS.notes) this.notes.push({ path, text });
  }

  doc(fields: Fields): Doc {
    fields.get('version');
    const page = this.#readPage(fields.record('page'));
    this.#page = page;
    const doc: Doc = {
      version: DOC_VERSION,
      name: fields.text('name', LIMITS.line),
      page,
      palette: this.#palette(fields.record('palette')),
      ground: this.#paint(fields, 'ground', 'paper'),
      details: this.#details(fields.record('details')),
      sound: fields.get('sound') === null ? null : this.#sound(fields.record('sound')),
      range: this.#range(fields.record('range')),
      layout: fields.get('layout') === null ? null : this.#layout(fields.record('layout')),
      grid: this.#grid(fields.record('grid')),
      guides: this.#guides(fields.record('guides')),
      objects: this.#objects(fields, 'objects', 0),
      ...present({
        motion: fields.maybe('motion', () => this.#motion(fields.record('motion'))),
        series: fields.maybe('series', () => this.#series(fields.record('series'))),
      }),
    };
    fields.done();
    return doc;
  }

  #motion(fields: Fields): Motion {
    const idsOf = <T extends string>(all: readonly { id: T }[]) => all.map(({ id }) => id);
    const motion = {
      how: fields.choice('how', idsOf(MOTIONS), PLAIN_MOTION.how),
      length: fields.number('length', 0.01, 1, PLAIN_MOTION.length),
      depth: fields.number('depth', 0, 1, PLAIN_MOTION.depth),
      easing: fields.choice('easing', idsOf(EASINGS), PLAIN_MOTION.easing),
      direction: fields.choice('direction', idsOf(DIRECTIONS), PLAIN_MOTION.direction),
      phase: fields.number('phase', 0, 1, PLAIN_MOTION.phase),
      still: fields.get('still') === null ? null : fields.number('still', 0, 1, 1),
    };
    fields.done();
    return motion;
  }

  #series(fields: Fields): Series | undefined {
    const wanted = fields.list('vary', 20);
    const vary = VARIES.map(({ id }) => id).filter((id) => wanted.includes(id));
    if (vary.length !== wanted.length) fields.note('vary', 'What is not known is left out.');
    const ids = new Set<string>();
    const sheets = fields.list('sheets', LIMITS.sheets).flatMap((value, i): SeriesSheet[] => {
      const path = `sheets.${i}`;
      if (!isRecord(value)) {
        fields.note(path, 'Left out: damaged.');
        return [];
      }
      const one = new Fields(value, fields.at(path), this);
      const sheet = {
        id: one.text('id', 60),
        sound: this.#sound(one.record('sound')),
        details: this.#details(one.record('details')),
        turn: one.whole('turn', 0, 1_000_000, 0),
      };
      one.done();
      const { id, sound } = sheet;
      if (!id || ids.has(id) || !sound) {
        fields.note(path, 'Left out: it has no sound, or no name of its own.');
        return [];
      }
      ids.add(id);
      return [{ ...sheet, sound }];
    });
    fields.done();
    if (sheets.length > 0) return { vary, sheets };
    fields.note('sheets', 'The series has no sheet, so there is none.');
    return undefined;
  }

  #readPage(fields: Fields): Page {
    const { least, most, ratio } = LIMITS.page;
    let width = fields.number('width', least, most, 210);
    let height = fields.number('height', least, most, 297);
    if (Math.max(width, height) > Math.min(width, height) * ratio) {
      fields.note('height', `Longer than ${ratio} times its width, or the other way round.`);
      width = Math.max(width, height / ratio);
      height = Math.max(height, width / ratio);
    }
    const half = Math.min(width, height) / 2;
    const page: Page = {
      width,
      height,
      unit: fields.choice('unit', UNITS, 'mm'),
      format: fields.text('format', 60, 'custom'),
      margin: fields.number('margin', 0, half, 0),
      // A printer wants the same bleed around a label as around a poster.
      bleed: fields.number('bleed', 0, Math.max(half, 10), 0),
      safe: fields.number('safe', 0, half, 0),
    };
    fields.done();
    return page;
  }

  #palette(fields: Fields): Palette {
    const colour = (value: unknown, path: string, otherwise: string): string => {
      if (typeof value === 'string' && isHex(value) && value.length === 7) return value;
      fields.note(path, 'Not a colour.');
      return otherwise;
    };
    const inks = fields.list('inks', 8).map((value, i) => colour(value, `inks.${i}`, '#111111'));
    if (inks.length === 0) fields.note('inks', 'There is no ink. Black is used.');
    const palette: Palette = {
      id: fields.text('id', 60, 'custom'),
      paper: colour(fields.get('paper'), 'paper', '#ffffff'),
      inks: inks.length > 0 ? inks : ['#111111'],
    };
    fields.done();
    return palette;
  }

  #details(fields: Fields): Details {
    const details: Details = {};
    for (const { id } of DETAIL_FIELDS) {
      if (fields.has(id)) details[id] = fields.text(id, LIMITS.text);
    }
    fields.done();
    return details;
  }

  #sound(fields: Fields): Doc['sound'] {
    const sound = { id: fields.text('id', LIMITS.line), name: fields.text('name', LIMITS.line) };
    fields.done();
    return sound.id ? sound : null;
  }

  #range(fields: Fields): Range {
    const range = { from: fields.number('from', 0, 1, 0), to: fields.number('to', 0, 1, 1) };
    fields.done();
    if (range.to - range.from >= 0.0005) return range;
    fields.note('to', 'Nothing lies between the two ends. All of the sound is used.');
    return { from: 0, to: 1 };
  }

  #layout(fields: Fields): Doc['layout'] {
    const id = fields.text('id', 60);
    const title = fields.number('title', 0.02, 4, 1);
    const caption = fields.number('caption', 0.001, 0.2, 0.0165);
    const artist = fields.maybe('artist', () => fields.number('artist', 1, 4, 1));
    const rules = fields.maybe('rules', () => fields.number('rules', 2, 3, 2));
    fields.done();
    if (layoutOf(id)) return { id, title, caption, ...present({ artist, rules }) };
    fields.note('id', 'Unknown layout. Objects stay where they were last.');
    return null;
  }

  #grid(fields: Fields): Doc['grid'] {
    const long = Math.max(this.#page.width, this.#page.height);
    const grid = {
      columns: fields.whole('columns', 0, 60, 0),
      rows: fields.whole('rows', 0, 60, 0),
      gutter: fields.number('gutter', 0, long, 0),
      baseline: fields.number('baseline', 0, long, 0),
      shown: fields.boolean('shown'),
    };
    fields.done();
    // Lines closer than this would only be a grey sheet.
    if (grid.baseline > 0 && grid.baseline < long / 2000) {
      fields.note('baseline', 'Too close together, so it is off.');
      grid.baseline = 0;
    }
    return grid;
  }

  #guides(fields: Fields): Doc['guides'] {
    const lines = (key: string) => fields.numbers(key, 200, -LIMITS.length, LIMITS.length);
    const home = fields.maybe('home', () => this.#home(fields.record('home')));
    const guides = { across: lines('across'), down: lines('down'), ...(home && { home }) };
    fields.done();
    return guides;
  }

  #objects(fields: Fields, key: string, depth: number): DocObject[] {
    return fields.list(key, LIMITS.objects).flatMap((raw, i) => {
      const path = `${key}.${i}`;
      if (!isRecord(raw)) {
        fields.note(path, 'Left out: not an object.');
        return [];
      }
      if (this.#count >= LIMITS.objects) {
        fields.note(path, `Left out: more than ${LIMITS.objects} objects.`);
        return [];
      }
      this.#count++;
      const object = this.#object(new Fields(raw, fields.at(path), this), depth);
      return object ? [object] : [];
    });
  }

  #object(fields: Fields, depth: number): DocObject | null {
    const kind = fields.get('kind');
    const read = {
      art: () => this.#art(fields),
      text: () => this.#text(fields),
      shape: () => this.#shape(fields),
      image: () => this.#image(fields),
      texture: () => this.#texture(fields),
      group: () => this.#group(fields, depth),
    };
    if (typeof kind !== 'string' || !Object.hasOwn(read, kind)) {
      fields.note('kind', 'Left out: an unknown kind of object.');
      return null;
    }
    const object = read[kind as keyof typeof read]();
    if (object) fields.done();
    if (!object?.home || object.kind === 'group') return object;
    const given = this.#given(fields);
    if (given === undefined) return object;
    if (given) return { ...object, home: { ...object.home, given } };
    fields.note('home.given', 'Damaged. The object no longer remembers its earlier page.');
    const { home: _, ...rest } = object;
    return rest;
  }

  /** What the layout wrote into an object, read as if the object itself had it. */
  #given(fields: Fields): Given | null | undefined {
    const object = fields.all();
    const given = (object.home as Raw).given;
    if (given === undefined) return undefined;
    if (!isRecord(given)) return null;
    const part = (raw: unknown) => {
      if (!isRecord(raw) || !Object.keys(raw).every((key) => GIVEN.includes(key))) return null;
      const { home: _, ...tried } = { ...object, ...raw } as Record<string, unknown>;
      if (raw.style !== undefined) {
        if (!isRecord(raw.style) || !isRecord(object.style)) return null;
        tried.style = { ...object.style, ...raw.style };
      }
      for (const key of Object.keys(raw)) if (raw[key] === null) delete tried[key];
      const reader = new DocReader();
      reader.#page = this.#page;
      const read = reader.#object(new Fields(tried, '', reader), LIMITS.depth);
      if (!read || reader.notes.length > 0) return null;
      const good = read as unknown as Raw;
      const style = good.style as Raw;
      return Object.fromEntries(
        Object.keys(raw).map((key) => {
          if (raw[key] === null) return [key, null];
          if (key !== 'style') return [key, good[key]];
          return [key, pick(style, Object.keys(raw.style as Raw))];
        }),
      );
    };
    const [was, put] = [part(given.was), part(given.put)];
    return was && put ? { was, put } : null;
  }

  #id(fields: Fields): string {
    const given = fields.text('id', 80);
    let id = given || 'object';
    for (let n = 2; this.#ids.has(id); n++) id = `${given || 'object'}-${n}`;
    if (id !== given) fields.note('id', 'Missing or used twice. It got a new one.');
    this.#ids.add(id);
    return id;
  }

  #base(fields: Fields) {
    const optional = {
      name: fields.maybe('name', () => fields.text('name', LIMITS.line)),
      role: fields.maybe('role', () => fields.choice('role', ROLES, 'fact')),
      brought: fields.maybe('brought', () => fields.boolean('brought')),
      auto: fields.maybe('auto', () => fields.boolean('auto')),
      home: fields.maybe('home', () => this.#home(fields.record('home'))),
      pins: fields.maybe('pins', () => this.#pins(fields.record('pins'))),
      hidden: fields.maybe('hidden', () => fields.boolean('hidden')),
      locked: fields.maybe('locked', () => fields.boolean('locked')),
    };
    return {
      id: this.#id(fields),
      place: this.#place(fields.record('place')),
      opacity: fields.number('opacity', 0, 1, 1),
      blend: fields.choice('blend', BLENDS, 'normal'),
      ...present(optional),
    };
  }

  #place(fields: Fields, otherwise?: Placement): Placement {
    const { width, height } = this.#page;
    const far = LIMITS.length;
    const place: Placement = {
      x: fields.number('x', -far, far, otherwise?.x ?? width / 2),
      y: fields.number('y', -far, far, otherwise?.y ?? height / 2),
      width: fields.number('width', 0, far, otherwise?.width ?? width / 2),
      height: fields.number('height', 0, far, otherwise?.height ?? height / 2),
      turn: fields.number('turn', -36_000, 36_000, 0),
      flipX: fields.boolean('flipX'),
      flipY: fields.boolean('flipY'),
    };
    fields.done();
    return place;
  }

  #pins(fields: Fields): Pins {
    const pins = present({
      x: fields.maybe('x', () => fields.choice('x', PINS, 'middle')),
      y: fields.maybe('y', () => fields.choice('y', PINS, 'middle')),
      elastic: fields.maybe('elastic', () => fields.boolean('elastic')),
    });
    fields.done();
    return pins;
  }

  /** Where it was on another page. Damaged, it is only forgotten: the object stays where it is. */
  #home(fields: Fields): Home | undefined {
    const size = (raw: unknown): PageSize | null => {
      if (!isRecord(raw)) return null;
      const { width, height } = raw;
      const good = (value: unknown): value is number =>
        typeof value === 'number' && value >= LIMITS.page.least && value <= LIMITS.page.most;
      return good(width) && good(height) ? { width, height } : null;
    };
    const page = size(fields.get('page'));
    const was = geometryOf(fields.get('was'));
    const put = geometryOf(fields.get('put'));
    // Belongs to objects, and is read with them.
    fields.get('given');
    fields.done();
    if (page && was && put) return { page, was, put };
    fields.note('page', 'Damaged. The object no longer remembers its earlier page.');
    return undefined;
  }

  #colour(value: unknown): Colour | null {
    return typeof value === 'string' && isColour(value) ? value : null;
  }

  #colourAt(fields: Fields, key: string, otherwise: Colour): Colour {
    const colour = this.#colour(fields.get(key));
    if (colour === null) fields.note(key, 'Not a colour.');
    return colour ?? otherwise;
  }

  #paint(fields: Fields, key: string, otherwise: Paint): Paint {
    const value = fields.get(key);
    if (value === 'none') return value;
    const colour = this.#colour(value);
    if (colour !== null) return colour;
    if (isRecord(value)) {
      const gradient = fields.record(key);
      const stops = this.#stops(gradient);
      const type = gradient.choice('type', ['linear', 'radial'], 'linear');
      const angle = gradient.number('angle', -3600, 3600, 0);
      gradient.done();
      if (stops) return { type, angle, stops };
    }
    fields.note(key, 'Neither a colour nor a gradient.');
    return otherwise;
  }

  #stops(fields: Fields): Stop[] | null {
    const stops = fields.list('stops', 32).flatMap((raw, i) => {
      const [at, colour] = isRecord(raw) ? [raw.at, this.#colour(raw.colour)] : [null, null];
      if (typeof at === 'number' && at >= 0 && at <= 1 && colour !== null) {
        return [{ at: at + 0, colour }];
      }
      fields.note(`stops.${i}`, 'Left out: not a place from 0 to 1 with a colour.');
      return [];
    });
    return stops.length > 0 ? stops : null;
  }

  #art(fields: Fields): ArtObject | null {
    const id = fields.get('family');
    const family = ALL_FAMILIES.find((item) => item.id === id);
    const form = family?.forms.find((item) => item.id === fields.get('form'));
    if (!family || !form) {
      fields.note(family ? 'form' : 'family', 'Left out: an artwork this version does not know.');
      return null;
    }
    const base = this.#base(fields);
    const page = Math.max(this.#page.width, this.#page.height);
    const long = Math.max(base.place.width, base.place.height, page);
    const steered = (to: string) =>
      isMarkTarget(to) || family.params.some((spec) => spec.id === to && isLive(spec, form.id));
    return {
      ...base,
      kind: 'art',
      family: family.id as ArtObject['family'],
      form: form.id,
      params: this.#params(fields.record('params'), family.params, form),
      by: fields.choice('by', INK_BY, 'one'),
      colours: this.#artColours(fields.record('colours')),
      mappings: fields.list('mappings', 32).flatMap((raw, i) => {
        const mapping = isRecord(raw)
          ? this.#mapping(new Fields(raw, fields.at(`mappings.${i}`), this))
          : null;
        // One that suits another form does nothing here, and is wanted again when that form is.
        const known =
          mapping &&
          (steered(mapping.to) || family.params.some(({ id: own }) => own === mapping.to));
        if (!known) fields.note(`mappings.${i}`, 'Left out: it joins nothing that exists.');
        return known ? [mapping] : [];
      }),
      reading: this.#reading(fields.record('reading')),
      seed: fields.whole('seed', 0, 0xffffffff, 0),
      line: fields.number('line', long / LIMITS.units, long, long / 1000),
      overprint: fields.boolean('overprint', true),
      ...present({
        range: fields.maybe('range', () => this.#range(fields.record('range'))),
        sound: fields.maybe('sound', () => fields.text('sound', LIMITS.line)),
        slip: fields.maybe('slip', () => fields.number('slip', -page, page, 0)),
        held: fields.maybe('held', () =>
          fields.list('held', 60).flatMap((own) => {
            const spec = family.params.find((item) => item.id === own);
            return spec ? [spec.id] : [];
          }),
        ),
        offset: fields.maybe('offset', () => {
          if (fields.get('offset') === 'place') return 'place' as const;
          const offset = fields.record('offset');
          const at = { x: offset.number('x', -1e6, 1e6, 0), y: offset.number('y', -1e6, 1e6, 0) };
          offset.done();
          return at;
        }),
      }),
    };
  }

  #params(
    fields: Fields,
    specs: (typeof ALL_FAMILIES)[number]['params'],
    form: (typeof ALL_FAMILIES)[number]['forms'][number],
  ): Params {
    const params: Record<string, number> = {};
    for (const { id, min, max, step, forms, absent } of specs) {
      const wanted = forms?.includes(form.id) ?? true;
      if (!(wanted && absent === undefined) && !fields.has(id)) continue;
      const middle = min + Math.round((max - min) / 2 / step) * step;
      params[id] = fields.number(id, min, max, form.start?.params[id] ?? middle);
    }
    fields.done();
    return params;
  }

  #artColours(fields: Fields): ArtColours {
    const kind = fields.choice('kind', ['inks', 'ramp'], 'inks');
    if (kind === 'ramp') {
      const stops = this.#stops(fields);
      const steps = fields.whole('steps', 2, MOST_STEPS, 6);
      fields.done();
      if (stops) return { kind, stops, steps };
    }
    const colours = (kind === 'inks' ? fields.list('colours', MOST_STEPS) : []).map((value, i) => {
      const colour = this.#colour(value);
      if (colour === null) fields.note(`colours.${i}`, 'Not a colour.');
      return colour ?? 'ink1';
    });
    fields.done();
    if (colours.length === 0) fields.note('colours', 'No colour is left. The main ink is used.');
    return { kind: 'inks', colours: colours.length > 0 ? colours : ['ink1'] };
  }

  #mapping(fields: Fields): Mapping | null {
    const from = FEATURE_IDS.find((id) => id === fields.get('from'));
    const to = fields.text('to', 60);
    if (!from) return null;
    const second = fields.maybe('with', () => {
      const other = fields.record('with');
      const how = other.choice('how', ['multiply', 'add', 'most', 'least', 'minus'], 'multiply');
      const own = FEATURE_IDS.find((id) => id === other.get('from'));
      other.done();
      if (!own) fields.note('with', 'Left out: an unknown measurement.');
      return own && { from: own, how };
    });
    const mapping: Mapping = {
      from,
      to,
      input: fields.span('input', true),
      output: fields.span('output', false),
      invert: fields.boolean('invert'),
      smooth: fields.number('smooth', 0, 1, 0.1),
      threshold: fields.number('threshold', 0, 1, 0),
      curve: fields.number('curve', -1, 1, 0),
      steps: fields.whole('steps', 0, 64, 0),
      ...present({ with: second, off: fields.maybe('off', () => fields.boolean('off')) }),
    };
    fields.done();
    return mapping;
  }

  #reading(fields: Fields): Reading {
    const reading: Reading = {
      floor: fields.number('floor', 0, 0.9, 0),
      contrast: fields.number('contrast', 0.2, 4, 1),
      ...present({ even: fields.maybe('even', () => fields.number('even', 0, 1, 0)) }),
    };
    fields.done();
    return reading;
  }

  #text(fields: Fields): TextObject {
    return {
      ...this.#base(fields),
      kind: 'text',
      text: fields.text('text', LIMITS.text),
      style: this.#style(fields.record('style')),
      sizing: this.#sizing(fields.record('sizing')),
      fill: this.#paint(fields, 'fill', 'ink1'),
      ...this.#stroke(fields),
      ...present({
        curve: fields.maybe('curve', () => this.#curve(fields.record('curve')) ?? undefined),
        joined: fields.maybe('joined', () => fields.boolean('joined')),
      }),
    };
  }

  #stroke(fields: Fields) {
    return {
      stroke: this.#paint(fields, 'stroke', 'none'),
      strokeWidth: fields.number('strokeWidth', 0, LIMITS.length, 0),
    };
  }

  #style(fields: Fields): TextStyle {
    const short = Math.min(this.#page.width, this.#page.height);
    /** Tags of four characters, as in font files. */
    const tags = (key: string, low: number, high: number): Record<string, number> => {
      const tagged = fields.record(key);
      const out: Record<string, number> = {};
      for (const tag of tagged.keys().slice(0, 64)) {
        if (/^[\w ]{4}$/.test(tag)) out[tag] = tagged.number(tag, low, high, 0);
      }
      tagged.done();
      return out;
    };
    const style: TextStyle = {
      font: fields.text('font', 200, 'schibsted-grotesk') || 'schibsted-grotesk',
      italic: fields.boolean('italic'),
      axes: tags('axes', -10_000, 10_000),
      size: fields.number('size', 0.01, LIMITS.length, short / 20),
      tracking: fields.number('tracking', -1, 10, 0),
      leading: fields.number('leading', 0, 10, 1.2),
      paragraph: fields.number('paragraph', 0, 20, 0),
      case: fields.choice('case', CASES, 'typed'),
      align: fields.choice('align', ALIGNS, 'start'),
      features: tags('features', 0, 99),
    };
    fields.done();
    return style;
  }

  #sizing(fields: Fields): Sizing {
    const lines = () => fields.whole('lines', 1, 200, 2);
    const read = (): Sizing => {
      const mode = fields.choice('mode', ['natural', 'width', 'box', 'fit'], 'natural');
      if (mode === 'natural') return { mode };
      if (mode === 'width') {
        return {
          mode,
          ...present({
            even: fields.maybe('even', () => fields.boolean('even')),
            lines: fields.maybe('lines', lines),
          }),
        };
      }
      if (mode === 'box') {
        return {
          mode,
          down: fields.choice('down', ['start', 'centre', 'end'], 'start'),
          overflow: fields.choice('overflow', ['show', 'cut'], 'show'),
        };
      }
      return {
        mode,
        lines: lines(),
        ...present({
          exact: fields.maybe('exact', () => fields.boolean('exact')),
          even: fields.maybe('even', () => fields.boolean('even')),
          careful: fields.maybe('careful', () => fields.boolean('careful')),
        }),
      };
    };
    const sizing = read();
    fields.done();
    return sizing;
  }

  #curve(fields: Fields): Curve | null {
    const kind = fields.choice('kind', ['circle', 'arc', 'path'], 'arc');
    const lift = () =>
      present({ lift: fields.maybe('lift', () => fields.number('lift', -10, 10, 0)) });
    let curve: Curve | null;
    if (kind === 'arc') curve = { kind, bend: fields.number('bend', -100, 100, 0) };
    else {
      const inside = fields.boolean('inside');
      if (kind === 'circle') {
        curve = { kind, at: fields.number('at', -3600, 3600, 0), inside, ...lift() };
      } else {
        const path = fields.text('path', LIMITS.path);
        const at = fields.number('at', 0, 1, 0.5);
        const fine = readPath(path) !== null;
        // Without its line the text is a straight one.
        if (!fine) fields.note('path', 'Damaged. The text is set straight.');
        curve = fine ? { kind, path, at, inside, ...lift() } : null;
      }
    }
    fields.done();
    return curve;
  }

  #shape(fields: Fields): ShapeObject | null {
    const shape = SHAPES.find((kind) => kind === fields.get('shape'));
    const path = fields.maybe('path', () => fields.text('path', LIMITS.path));
    if (!shape || (shape === 'path' && !readPath(path ?? ''))) {
      fields.note(shape ? 'path' : 'shape', 'Left out: a shape that cannot be read.');
      return null;
    }
    return {
      ...this.#base(fields),
      kind: 'shape',
      shape,
      fill: this.#paint(fields, 'fill', 'ink1'),
      ...this.#stroke(fields),
      ...present({
        path,
        corner: fields.maybe('corner', () => fields.number('corner', 0, LIMITS.length, 0)),
        points: fields.maybe('points', () => fields.whole('points', 3, 60, 5)),
        inner: fields.maybe('inner', () => fields.number('inner', 0, 360, 0.45)),
        evenOdd: fields.maybe('evenOdd', () => fields.boolean('evenOdd')),
        dash: fields.maybe('dash', () => {
          const dash = fields.numbers('dash', 16, 0, 1000);
          // A line made of nothing but gaps never ends in some programs.
          return dash.some((length) => length > 0) ? dash : [];
        }),
        cap: fields.maybe('cap', () => fields.choice('cap', ['butt', 'round', 'square'], 'butt')),
      }),
    };
  }

  #image(fields: Fields): ImageObject | null {
    const asset = fields.get('asset');
    // A name and never an address, so opening a document cannot fetch anything.
    if (typeof asset !== 'string' || !/^[\w-]{1,128}$/.test(asset)) {
      fields.note('asset', 'Left out: a picture without a usable name.');
      return null;
    }
    const natural = fields.record('natural');
    const focus = fields.record('focus');
    const object: ImageObject = {
      ...this.#base(fields),
      kind: 'image',
      asset,
      natural: {
        width: natural.whole('width', 1, 100_000, 1000),
        height: natural.whole('height', 1, 100_000, 1000),
      },
      fit: fields.choice('fit', ['cover', 'contain', 'stretch'], 'cover'),
      focus: { x: focus.number('x', 0, 1, 0.5), y: focus.number('y', 0, 1, 0.5) },
      zoom: fields.number('zoom', 0.01, 100, 1),
      treatment: fields.choice(
        'treatment',
        ['none', 'grey', 'duotone', 'halftone', 'dither'],
        'none',
      ),
      colour: this.#colourAt(fields, 'colour', 'ink1'),
    };
    natural.done();
    focus.done();
    return object;
  }

  #texture(fields: Fields): TextureObject {
    const short = Math.min(this.#page.width, this.#page.height);
    return {
      ...this.#base(fields),
      kind: 'texture',
      texture: fields.choice('texture', TEXTURES, 'paper'),
      grain: fields.number('grain', short / 20_000, short, short / 500),
      amount: fields.number('amount', 0, 1, 0.5),
      seed: fields.whole('seed', 0, 0xffffffff, 0),
      colour: this.#colourAt(fields, 'colour', 'ink1'),
    };
  }

  #group(fields: Fields, depth: number): DocObject | null {
    if (depth >= LIMITS.depth) {
      fields.note('children', `Left out: more than ${LIMITS.depth} groups inside each other.`);
      return null;
    }
    const base = this.#base(fields);
    const children = this.#objects(fields, 'children', depth + 1);
    const masked = fields.maybe('masked', () => fields.boolean('masked'));
    if (children.length === 0) {
      fields.note('children', 'Left out: an empty group.');
      return null;
    }
    return { ...base, kind: 'group', children, ...present({ masked }) };
  }
}

/** For parts that are missing as a whole, which is noted once. */
const SILENT = new (class extends DocReader {
  override note(): void {}
})();

/** Keys without a value are left out, so that a document reads back as it was written. */
function present<T extends object>(fields: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as never;
}

/** Geometry as `changePage` wrote it, or null. */
function geometryOf(raw: unknown): Geometry | null {
  if (!isRecord(raw)) return null;
  const out: Geometry = {};
  const finite = (value: unknown): value is number =>
    typeof value === 'number' && Math.abs(value) <= LIMITS.length * 100;
  if (raw.placement !== undefined) {
    const at = raw.placement;
    if (!isRecord(at)) return null;
    const { x, y, width, height, turn, flipX, flipY } = at;
    if (![x, y, width, height, turn].every(finite)) return null;
    if ((width as number) < 0 || (height as number) < 0) return null;
    if (typeof flipX !== 'boolean' || typeof flipY !== 'boolean') return null;
    out.placement = { x, y, width, height, turn, flipX, flipY } as Placement;
  }
  if (raw.sizes !== undefined) {
    if (!isRecord(raw.sizes)) return null;
    const sizes = Object.entries(raw.sizes);
    if (sizes.length > 32) return null;
    if (!sizes.every(([key, value]) => /^[a-z][\w.]{0,40}$/i.test(key) && finite(value)))
      return null;
    out.sizes = Object.fromEntries(sizes) as Record<string, number>;
  }
  for (const key of ['across', 'down'] as const) {
    const lines = raw[key];
    if (lines === undefined) continue;
    if (!Array.isArray(lines) || lines.length > 200 || !lines.every(finite)) return null;
    out[key] = lines;
  }
  if (raw.auto !== undefined) {
    if (typeof raw.auto !== 'boolean') return null;
    out.auto = raw.auto;
  }
  return out;
}
