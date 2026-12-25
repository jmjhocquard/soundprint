import { ALL_FAMILIES, type FamilyId, familyOf } from '../art/families.ts';
import { LAYOUT_GROUPS, layoutOf } from '../doc/layouts.ts';
import { NAMED_PALETTES, PALETTE_GROUPS } from '../doc/palettes.ts';
import { LIMITS } from '../doc/read.ts';
import type {
  ArtObject,
  DetailField,
  Details,
  Doc,
  DocObject,
  Series,
  SeriesSheet,
  TextObject,
  Vary,
} from '../doc/types.ts';
import { DETAIL_FIELDS, VARIES } from '../doc/types.ts';
import { CATALOGUE } from '../fonts/catalogue.ts';
import { PAIRINGS } from '../fonts/collections.ts';
import { varied } from '../studio/settings.ts';
import { setFamily, setForm } from './artwork.ts';
import { withParts } from './page.ts';
import { setPalette } from './palettes.ts';
import { setSound, wordsOf } from './sound.ts';
import { isHeld, leavesIn, rebuild, walk } from './tree.ts';
import { setFont } from './type.ts';

/**
 * A series is one document, the pattern, and a list of what each sheet has of
 * its own. Sheets are worked out from it whenever they are needed, so a change
 * to the pattern reaches all of them.
 */

export const MOST_SHEETS = LIMITS.sheets;

type Sound = SeriesSheet['sound'];

/** So many steps on from the present one, round and round. One that is not in the list comes before its start. */
function onward<T>(all: readonly T[], now: (one: T) => boolean, turn: number): T | undefined {
  const at = all.findIndex(now);
  return all[(at + turn) % all.length];
}

function withPalette(doc: Doc, turn: number): Doc {
  const { id } = doc.palette;
  const same = PALETTE_GROUPS.find(({ palettes }) => palettes.some((one) => one.id === id));
  const next = onward(same?.palettes ?? NAMED_PALETTES, (one) => one.id === id, turn);
  return next && next.id !== id ? setPalette(doc, next) : doc;
}

/** A sheet without a layout was placed by hand and stays as it is. */
function withLayout(doc: Doc, turn: number): Doc {
  const { layout } = doc;
  if (!layout) return doc;
  const same = LAYOUT_GROUPS.find(({ layouts }) => layouts.includes(layout.id));
  const id = onward(same?.layouts ?? [], (one) => one === layout.id, turn);
  if (!id || !layoutOf(id) || id === layout.id) return doc;
  return { ...withParts(doc, id), layout: { ...layout, id } };
}

const fontOf = (id: string) => CATALOGUE.find((family) => family.id === id);

function withFonts(doc: Doc, turn: number): Doc {
  const texts = [...walk(doc.objects)].flatMap(({ object }) =>
    object.kind === 'text' && !isHeld(doc, object.id) ? [object] : [],
  );
  const titles = texts.filter(({ role }) => role === 'title');
  const largest = texts.reduce<TextObject | null>(
    (best, text) => (!best || text.style.size > best.style.size ? text : best),
    null,
  );
  const heads = titles.length > 0 ? titles : largest ? [largest] : [];
  const pair = onward(PAIRINGS, (one) => one.title === heads[0]?.style.font, turn);
  const [title, text] = [fontOf(pair?.title ?? ''), fontOf(pair?.text ?? '')];
  if (!title || !text) return doc;
  const isHead = new Set(heads.map(({ id }) => id));
  const change = new Set(texts.map(({ id }) => id));
  return rebuild(doc, (object) =>
    object.kind === 'text' && change.has(object.id)
      ? setFont(object, isHead.has(object.id) ? title : text)
      : object,
  );
}

function withArt(art: ArtObject, vary: ReadonlySet<Vary>, turn: number): ArtObject {
  let next = art;
  if (vary.has('family')) {
    const family = onward(ALL_FAMILIES, ({ id }) => id === art.family, turn);
    if (family) next = setFamily(next, family.id as FamilyId);
  }
  if (vary.has('form')) {
    const form = onward(familyOf(next.family).forms, ({ id }) => id === next.form, turn);
    if (form) next = setForm(next, form.id);
  }
  if (vary.has('params')) {
    const { params, held = [] } = next;
    const kept = Object.fromEntries(
      held.flatMap((id) => (params[id] === undefined ? [] : [[id, params[id]]])),
    );
    const moved = varied(params, familyOf(next.family).params, next.form, turn);
    next = { ...next, params: { ...moved, ...kept } };
  }
  if (vary.has('seed')) next = { ...next, seed: (next.seed + Math.imul(turn, 0x9e3779b1)) >>> 0 };
  return next;
}

/** One sheet of a series as a document of its own. Locked objects stay as they are. */
export function sheetOf(pattern: Doc, { sound, details, turn }: SeriesSheet): Doc {
  const { series, ...plain } = pattern;
  let doc: Doc = setSound(plain, sound);
  if (pattern.sound?.id !== sound.id) {
    const { title } = wordsOf(sound);
    doc = { ...doc, details: { ...doc.details, ...(title && { title }) } };
  }
  doc = { ...doc, details: { ...doc.details, ...details } };
  doc = { ...doc, name: doc.details.title?.trim() || sound.name || pattern.name };
  const vary = new Set(turn === 0 ? [] : series?.vary);
  if (vary.has('palette')) doc = withPalette(doc, turn);
  if (vary.has('layout')) doc = withLayout(doc, turn);
  if (vary.has('type')) doc = withFonts(doc, turn);
  const free = new Set(
    leavesIn(
      doc,
      doc.objects.map(({ id }) => id),
    ).flatMap(({ id }) => (isHeld(doc, id) ? [] : [id])),
  );
  return rebuild(
    doc,
    (object): DocObject =>
      object.kind === 'art' && free.has(object.id) ? withArt(object, vary, turn) : object,
  );
}

const withSheets = (doc: Doc, sheets: readonly SeriesSheet[]): Doc => {
  if (sheets.length > 0) {
    return { ...doc, series: { vary: doc.series?.vary ?? [], sheets } };
  }
  const { series: _, ...rest } = doc;
  return rest;
};

/** The sheets there are. Without a series, that is the document itself, if it has a sound. */
export const sheetsOf = ({ series, sound }: Doc): readonly SeriesSheet[] =>
  series?.sheets ?? (sound ? [{ id: 's1', sound, details: {}, turn: 0 }] : []);

const nextTurn = (sheets: readonly SeriesSheet[]): number =>
  sheets.reduce((most, { turn }) => Math.max(most, turn + 1), 0);

const freeId = (sheets: readonly SeriesSheet[]): string => {
  let n = sheets.length + 1;
  while (sheets.some(({ id }) => id === `s${n}`)) n++;
  return `s${n}`;
};

/** One more sheet for each sound, as many as there is room for. */
export function addSounds(doc: Doc, sounds: readonly Sound[]): Doc {
  const sheets = [...sheetsOf(doc)];
  for (const sound of sounds.slice(0, Math.max(0, MOST_SHEETS - sheets.length))) {
    sheets.push({ id: freeId(sheets), sound, details: {}, turn: nextTurn(sheets) });
  }
  return withSheets(doc, sheets);
}

/** The same track once more, beside the first one, with another turn. */
export function addVersion(doc: Doc, id: string): Doc {
  const sheets = sheetsOf(doc);
  const at = sheets.findIndex((sheet) => sheet.id === id);
  const from = sheets[at];
  if (!from || sheets.length >= MOST_SHEETS) return doc;
  const next = { ...from, id: freeId(sheets), turn: nextTurn(sheets) };
  return withSheets(doc, [...sheets.slice(0, at + 1), next, ...sheets.slice(at + 1)]);
}

/** Draws one sheet differently, without a word about the others. */
export const turnSheet = (doc: Doc, id: string): Doc =>
  change(doc, id, () => ({
    turn: nextTurn(sheetsOf(doc)),
  }));

export const removeSheet = (doc: Doc, id: string): Doc =>
  withSheets(
    doc,
    sheetsOf(doc).filter((sheet) => sheet.id !== id),
  );

/** So many places on, or back when negative. */
export function moveSheet(doc: Doc, id: string, by: number): Doc {
  const sheets = [...sheetsOf(doc)];
  const at = sheets.findIndex((sheet) => sheet.id === id);
  const to = Math.min(sheets.length - 1, Math.max(0, at + by));
  if (at < 0 || to === at) return doc;
  sheets.splice(to, 0, ...sheets.splice(at, 1));
  return withSheets(doc, sheets);
}

function change(doc: Doc, id: string, how: (sheet: SeriesSheet) => Partial<SeriesSheet>): Doc {
  const sheets = sheetsOf(doc);
  if (!sheets.some((sheet) => sheet.id === id)) return doc;
  return withSheets(
    doc,
    sheets.map((sheet) => (sheet.id === id ? { ...sheet, ...how(sheet) } : sheet)),
  );
}

/** Words for one sheet alone. None at all brings back those it shares. */
export const setSheetDetail = (doc: Doc, id: string, field: DetailField, value: string): Doc =>
  change(doc, id, ({ details }) => {
    const { [field]: _, ...rest } = details;
    const next: Details = value.trim() === '' ? rest : { ...rest, [field]: value };
    return { details: next };
  });

/** Lets something differ between the sheets, or holds it in common. */
export function setVary(doc: Doc, what: Vary, on: boolean): Doc {
  const now = doc.series?.vary ?? [];
  if (now.includes(what) === on) return doc;
  const vary = VARIES.map(({ id }) => id).filter((id) => (id === what ? on : now.includes(id)));
  const sheets = sheetsOf(doc);
  return sheets.length > 0 ? { ...doc, series: { vary, sheets } satisfies Series } : doc;
}

/** Settings of every artwork that stay as they are while the others move. */
export const setHeld = (doc: Doc, param: string, on: boolean): Doc =>
  rebuild(doc, (object) => {
    if (object.kind !== 'art' || object.params[param] === undefined) return object;
    const { held = [], ...rest } = object;
    const next = held.filter((id) => id !== param);
    if (on) next.push(param);
    return next.length > 0 ? { ...rest, held: next } : rest;
  });

/** The details that the words of the pattern show, title first. The others would change nothing. */
export function detailsShown(doc: Doc): (typeof DETAIL_FIELDS)[number][] {
  const texts = [...walk(doc.objects)].flatMap(({ object }) =>
    object.kind === 'text' && !object.hidden ? [object.text] : [],
  );
  // The title also names the file.
  return DETAIL_FIELDS.filter(
    ({ id }) => id === 'title' || texts.some((text) => text.includes(`{${id}}`)),
  );
}

/**
 * Works sheets out and remembers them, so that what did not change is the same
 * object as before and need not be drawn again.
 */
export function sheetMaker(): (doc: Doc, sheet: SeriesSheet) => Doc {
  let pattern: Doc | null = null;
  let made = new WeakMap<SeriesSheet, Doc>();
  const alike = (a: Doc, b: Doc) =>
    a.series?.vary === b.series?.vary &&
    (Object.keys({ ...a, ...b }) as (keyof Doc)[]).every(
      (key) => key === 'series' || a[key] === b[key],
    );
  return (doc, sheet) => {
    if (pattern !== doc) {
      if (!pattern || !alike(pattern, doc)) made = new WeakMap();
      pattern = doc;
    }
    let one = made.get(sheet);
    if (!one) {
      one = sheetOf(doc, sheet);
      made.set(sheet, one);
    }
    return one;
  };
}
