import type { FamilyId } from '../art/families.ts';
import type { Reading } from '../art/passage.ts';
import type { Params } from '../art/types.ts';
import { fromClassic } from '../doc/classic.ts';
import { NAMED_PALETTES } from '../doc/palettes.ts';
import type { ArtObject, Doc, DocObject, TextObject } from '../doc/types.ts';
import { CATALOGUE, type CatalogueFamily } from '../fonts/catalogue.ts';
import { COLLECTIONS, type PresetCollection, type Recipe, type Use } from '../presets/library.ts';
import { PRESETS as FIRST } from '../v1/presets.ts';
import { openingSettings } from '../v1/settings.ts';
import { finishOf, setFinish } from './finish.ts';
import { startOf } from './make.ts';
import { withParts } from './page.ts';
import { RAMPS } from './palettes.ts';
import { rebuild } from './tree.ts';
import { setFont, setStyle } from './type.ts';

const fontOf = (id: string): CatalogueFamily => {
  const found = CATALOGUE.find((family) => family.id === id);
  if (!found) throw new RangeError(`Unknown font: ${id}`);
  return found;
};

/** What a preset puts on a sheet, before it is laid out. */
type Look = Pick<Doc, 'palette' | 'layout'> & {
  objects: readonly DocObject[];
  finish: string;
};

/**
 * Presets of the first edition whose drawing stood up as two bare slabs when a
 * piece had one quiet break. Sheets and links made with them keep the old one.
 */
const REDRAWN: Readonly<Record<string, { params: Params; reading: Reading }>> = {
  headland: {
    params: { rows: 15, relief: 92, lean: -34, soften: 40 },
    reading: { floor: 0.16, contrast: 1.3, even: 1 },
  },
  longshore: {
    params: { rows: 58, relief: 27, lean: -100, soften: 7, weight: 2.5 },
    reading: { floor: 0.3, contrast: 1.2, even: 1 },
  },
  survey: { params: { strips: 2 }, reading: { floor: 0.2, contrast: 1, even: 1 } },
  undertow: { params: {}, reading: { floor: 0.24, contrast: 1.2, even: 1 } },
  screenprint: { params: { way: 2 }, reading: { floor: 0.26, contrast: 1.2 } },
  burin: {
    params: { way: 2, strips: 3, pitch: 96, gain: 130 },
    reading: { floor: 0.2, contrast: 1.2, even: 0.8 },
  },
};

/** The parts of every sheet, as the first edition set them. */
function partsOf(doc: Doc, first: string): Look {
  const { details, page } = doc;
  const { title = '', artist = '', note = '' } = details;
  const sheet = fromClassic(openingSettings({ title, artist, note }, first), doc.sound);
  const line = Math.min(page.width, page.height) / 1000;
  const objects = sheet.objects.map((object): DocObject => {
    if (object.kind !== 'art') return object;
    const { params, reading } = { ...object, ...REDRAWN[first] };
    return { ...object, line, params: { ...object.params, ...params }, reading };
  });
  return { palette: sheet.palette, layout: sheet.layout, objects, finish: 'none' };
}

/** What people want to read comes first, what a meter shows last. */
const FIRST_FIGURES: readonly string[] = ['length', 'pulse', 'attacks', 'channels', 'peak', 'rms'];
/** Layouts that set the figures as a table, where all of them belong. */
const TABLES: readonly string[] = ['index', 'column'];

/** How large the artist is beside the small lines, by what the layout is like. */
const ARTIST: Readonly<Record<string, number>> = {
  ...{ plate: 2.2, masthead: 2.2, loud: 2.2, band: 2.2, split: 2.2 },
  ...{ columns: 2.2, flush: 2.2, overhang: 2.2, strip: 1.8, label: 1.5 },
  ...{ index: 1.5, column: 1.5, modules: 1.5, spine: 1.5, obi: 1.5, sleeve: 1.5 },
};

/** The figures of a sheet in the order they are printed in. Everything else stays in its place. */
export function inOrder(objects: readonly DocObject[]): DocObject[] {
  const figures = objects
    .filter(({ role }) => role === 'fact')
    .sort((a, b) => FIRST_FIGURES.indexOf(a.id) - FIRST_FIGURES.indexOf(b.id));
  return objects.map((object) => (object.role === 'fact' && figures.shift()) || object);
}

function lookOf(doc: Doc, recipe: Recipe): Look {
  const { palette: _, layout: __, objects } = partsOf(doc, FIRST[0]?.id as string);
  const named = NAMED_PALETTES.find(({ id }) => id === recipe.palette);
  if (!named) throw new RangeError(`Unknown palette: ${recipe.palette}`);
  const { id, paper, inks } = named;
  const palette = { id, paper, inks };
  const [family, form] = recipe.art.split('/') as [FamilyId, string];
  const start = startOf(family, form);
  const { ramp, layout, figures = TABLES.includes(layout) ? 6 : 3 } = recipe;
  const stops = ramp && RAMPS.find((one) => one.id === ramp[0])?.stops(palette, 'ink1');
  if (ramp && !stops) throw new RangeError(`Unknown gradient: ${ramp[0]}`);
  let facts = 0;
  return {
    palette,
    layout: {
      ...{ id: layout, title: recipe.title ?? 1 },
      caption: (recipe.small ?? 16.5) / 1000,
      artist: recipe.artist ?? ARTIST[layout] ?? 1,
      rules: 3,
    },
    finish: recipe.finish ?? 'none',
    objects: inOrder(objects).map((object): DocObject => {
      if (object.kind === 'art') {
        const art: ArtObject = {
          ...object,
          ...{ family, form, by: recipe.by, seed: recipe.seed ?? 0 },
          params: { ...start.params, ...recipe.params },
          reading: recipe.reading ?? start.reading,
          overprint: recipe.overprint ?? false,
          colours:
            ramp && stops
              ? { kind: 'ramp', stops, steps: ramp[1] }
              : { kind: 'inks', colours: inks.map((_, i) => `ink${i + 1}` as const) },
        };
        return art;
      }
      if (object.kind !== 'text') return object;
      if (object.role === 'title') return titled(object, recipe);
      const set = setFont(object, fontOf(recipe.text));
      if (object.role === 'fact' && ++facts > figures) return { ...set, hidden: true };
      return set;
    }),
  };
}

function titled(object: TextObject, recipe: Recipe): TextObject {
  const { font, cut, italic = false, letters = 'typed', tracking = 0, leading = 0.95 } = recipe;
  const plain = setStyle(object, { italic, case: letters, tracking, leading, features: {} });
  const set = setFont(plain, fontOf(font));
  return setStyle(set, { axes: { ...set.style.axes, ...cut } });
}

/**
 * Gives a sheet the look of a preset. The words, the sound, the size of the
 * sheet and what a person added themselves stay. Everything that had a part in
 * the layout, and an earlier print finish, are replaced.
 */
function dress(doc: Doc, look: Look): Doc {
  const plain = finishOf(doc) === 'none' ? doc : setFinish(doc, 'none');
  const own = rebuild(plain, (object) => {
    if (object.role || object.brought) return null;
    return object.kind === 'group' && object.children.length === 0 ? null : object;
  });
  const { palette, layout, objects, finish } = look;
  const bare: Doc = {
    ...own,
    ...{ palette, layout, ground: 'paper' },
    objects: [...objects, ...own.objects],
  };
  const whole = layout ? withParts(bare, layout.id) : bare;
  return finish === 'none' ? whole : setFinish(whole, finish);
}

export interface Preset {
  id: string;
  name: string;
  /** Family and form of its artwork. */
  art: string;
  layout: string;
  palette: string;
  font: string;
  uses: readonly Use[];
  apply(doc: Doc): Doc;
}

export interface PresetGroup extends Omit<PresetCollection, 'recipes'> {
  presets: readonly Preset[];
}

const fromRecipe = (recipe: Recipe): Preset => {
  const { id, name, art, layout, palette, font, uses } = recipe;
  return {
    ...{ id, name, art, layout, palette, font, uses },
    apply: (doc) => dress(doc, lookOf(doc, recipe)),
  };
};

/** Every preset, those of the first edition last. */
export const PRESET_GROUPS: readonly PresetGroup[] = [
  ...COLLECTIONS.map(({ recipes, ...rest }) => ({ ...rest, presets: recipes.map(fromRecipe) })),
  {
    id: 'first',
    name: 'First edition',
    says: 'The presets of Soundprint 1.',
    presets: FIRST.map(({ id, name, look }): Preset => {
      return {
        ...{ id, name, palette: look.palette, layout: look.template, uses: ['Poster', 'Sleeve'] },
        art: `${look.family}/${look.form}`,
        font: titleFont(id),
        apply: (doc) => dress(doc, partsOf(doc, id)),
      };
    }),
  },
];

export const PRESETS: readonly Preset[] = PRESET_GROUPS.flatMap(({ presets }) => presets);

function titleFont(first: string): string {
  const sheet = fromClassic(openingSettings({ title: '', artist: '', note: '' }, first));
  const title = sheet.objects.find(({ role }) => role === 'title');
  return title?.kind === 'text' ? title.style.font : '';
}
