import { LIMITS, type ReadResult, readDoc } from '../doc/read.ts';
import type { ArtObject, Doc, DocObject } from '../doc/types.ts';
import { finishOf, isFinish, setFinish } from './finish.ts';
import type { Preset } from './presets.ts';
import { resizePage } from './sheet.ts';
import { namer, rebuild, walk } from './tree.ts';

/**
 * A preset that a person makes of a sheet: how it looks, without what it says.
 * Pictures stay out as well. They belong to that one sheet, and would go along
 * to whomever the preset is passed on to.
 */
export function presetFrom(doc: Doc, name: string): Doc {
  const bare = rebuild(doc, (object) => {
    if (object.kind === 'image') return null;
    if (object.kind === 'group' && object.children.length === 0) return null;
    const { home: _, brought: __, ...rest } = object;
    if (rest.kind !== 'art') return rest;
    const { sound: ___, ...art } = rest;
    return art;
  });
  const { series: ____, motion: _____, ...look } = bare;
  return { ...look, name, details: {}, sound: null, range: { from: 0, to: 1 } };
}

/**
 * Gives a sheet the look of a person's own preset. As with every preset, the
 * words, the sound, the size of the sheet and what was added by hand stay.
 * Whatever else the preset brings goes again with the next one.
 */
export function wear(doc: Doc, preset: Doc): Doc {
  const { width, height, format } = doc.page;
  // What the layout places it places again. The rest finds its place on a sheet of this size.
  const sized = resizePage(preset, { objects: new Map() }, { width, height, format }, 'reflow');
  const by = Math.min(width, height) / Math.min(preset.page.width, preset.page.height);
  const plain = finishOf(doc) === 'none' ? doc : setFinish(doc, 'none');
  const own = rebuild(plain, (object) => {
    if (object.role || object.brought) return null;
    return object.kind === 'group' && object.children.length === 0 ? null : object;
  });
  const taken = new Set([...walk(own.objects)].map(({ object }) => object.id));
  const free = namer({ ...own, objects: [...own.objects, ...sized.objects] });
  const come = (object: DocObject): DocObject => {
    const { home: _, ...rest } = object;
    const next = {
      ...rest,
      ...(taken.has(object.id) && { id: free(object.kind) }),
      ...(!object.role && { brought: true }),
    } as DocObject;
    if (next.kind === 'group') return { ...next, children: next.children.map(come) };
    if (next.kind !== 'art' || !next.auto) return next;
    const { slip } = next;
    return { ...next, line: next.line * by, ...(slip !== undefined && { slip: slip * by }) };
  };
  const all = sized.objects.map(come);
  // A print finish lies over everything, also over what was added by hand.
  const over = all.filter(isFinish);
  const { margin, safe } = sized.page;
  return {
    ...own,
    page: { ...own.page, margin, safe },
    ...{ palette: preset.palette, ground: preset.ground, layout: preset.layout, grid: sized.grid },
    objects: [...all.filter((object) => !isFinish(object)), ...own.objects, ...over],
  };
}

export interface OwnPreset {
  id: string;
  name: string;
  group: string;
  made: number;
  doc: Doc;
}

/** The same shape as the presets that come with the studio, so that one browser shows both. */
export function asPreset({ id, name, doc }: OwnPreset): Preset {
  const leaves = [...walk(doc.objects)].map(({ object }) => object);
  const art = leaves.find((object): object is ArtObject => object.kind === 'art');
  const title = leaves.find(({ role }) => role === 'title');
  return {
    ...{ id, name, uses: [], palette: doc.palette.id, layout: doc.layout?.id ?? '' },
    art: art ? `${art.family}/${art.form}` : '',
    font: title?.kind === 'text' ? title.style.font : '',
    apply: (sheet) => wear(sheet, doc),
  };
}

export const MOST_IN_FILE = 200;

/** Presets as a file for somebody else. */
export const writePresets = (presets: readonly Pick<OwnPreset, 'name' | 'group' | 'doc'>[]) =>
  JSON.stringify({
    presets: presets.map(({ name, group, doc }) => ({ name, group, document: doc })),
  });

export interface ReadPreset extends Pick<OwnPreset, 'name' | 'group' | 'doc'> {
  /** Some of it could not be read, and was left out. */
  partly?: true;
}

type Listed = { name?: unknown; group?: unknown; document?: unknown } | null;

function listed(raw: unknown): Listed[] {
  const given = (raw ?? {}) as { presets?: unknown; document?: unknown };
  return Array.isArray(given.presets)
    ? given.presets.slice(0, MOST_IN_FILE)
    : [{ document: given.document ?? raw }];
}

const asText = (value: unknown, otherwise = ''): string =>
  (typeof value === 'string' ? value.trim().slice(0, 200) : '') || otherwise;

/** Whether a file with presets holds some that a newer Soundprint made. */
export function hasNewer(text: string): boolean {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return false;
  }
  return listed(raw).some((one) => {
    const read = readDoc(one?.document);
    return !read.ok && read.reason === 'newer';
  });
}

/**
 * Presets from a file: some that were saved, or the look of a whole document.
 * Nothing in it is trusted. Throws nothing, and leaves out what cannot be read.
 */
export function readPresets(text: string): ReadPreset[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  return listed(raw).flatMap((one) => {
    const read: ReadResult = readDoc(one?.document);
    if (!read.ok) return [];
    // The browser would not read it back.
    if (JSON.stringify(read.doc).length > LIMITS.json) return [];
    const name = asText(one?.name, asText(read.doc.name, 'Preset'));
    return [
      {
        name,
        group: asText(one?.group),
        doc: presetFrom(read.doc, name),
        ...(read.notes.length > 0 && { partly: true as const }),
      },
    ];
  });
}
