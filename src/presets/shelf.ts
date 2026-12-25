import { ALL_FAMILIES } from '../art/families.ts';
import { fromClassic } from '../doc/classic.ts';
import { luminance, toOklch } from '../doc/colour.ts';
import { LAYOUT_GROUPS, layoutOf } from '../doc/layouts.ts';
import type { ArtObject, Doc } from '../doc/types.ts';
import { finishOf } from '../editor/finish.ts';
import { PRESET_GROUPS, type Preset, type PresetGroup } from '../editor/presets.ts';
import { CATALOGUE } from '../fonts/catalogue.ts';
import { STYLES } from '../fonts/collections.ts';
import { openingSettings } from '../studio/settings.ts';
import type { Use } from './library.ts';

export const COLOURS = [
  { id: 'pale', name: 'Pale paper' },
  { id: 'tinted', name: 'Coloured paper' },
  { id: 'dark', name: 'Dark paper' },
  { id: 'one', name: 'One ink' },
  { id: 'ramp', name: 'A gradient' },
  { id: 'over', name: 'Inks over each other' },
  { id: 'finish', name: 'A print finish' },
] as const;
export type ColourKind = (typeof COLOURS)[number]['id'];

export interface PresetWish {
  query: string;
  /** One of `PRESET_GROUPS`, or none. */
  collection: string | null;
  /** A family of artwork. */
  drawing: string | null;
  /** The name of one of `LAYOUT_GROUPS`. */
  layouts: string | null;
  /** A style of the font of the title. */
  lettering: string | null;
  colour: ColourKind | null;
  use: Use | null;
}

export const NO_PRESET_WISH: PresetWish = {
  ...{ query: '', collection: null, drawing: null, layouts: null },
  ...{ lettering: null, colour: null, use: null },
};

interface Facts {
  family: string;
  /** What it is made of, to be read under its name. */
  says: string;
  layouts: string;
  lettering: readonly string[];
  colours: readonly ColourKind[];
  words: string;
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Any sheet does, since a preset brings all of this along itself. */
const ANY = fromClassic(openingSettings({ title: 'A', artist: '', note: '' }, 'escarpment'));

function coloursOf(doc: Doc): ColourKind[] {
  const art = doc.objects.find((object): object is ArtObject => object.kind === 'art');
  const { paper } = doc.palette;
  const [, chroma] = toOklch(paper);
  const stock = luminance(paper) < 0.08 ? 'dark' : chroma > 0.055 ? 'tinted' : 'pale';
  return [
    stock,
    ...(art?.colours.kind === 'ramp' ? (['ramp'] as const) : []),
    ...(art?.colours.kind === 'inks' && art.by === 'one' ? (['one'] as const) : []),
    ...(art?.overprint ? (['over'] as const) : []),
    ...(finishOf(doc) !== 'none' ? (['finish'] as const) : []),
  ];
}

function look(preset: Preset, group: Pick<PresetGroup, 'name'>): Facts {
  const [family, form] = preset.art.split('/');
  const drawing = ALL_FAMILIES.find(({ id }) => id === family);
  const shape = drawing?.forms.find(({ id }) => id === form);
  const layout = layoutOf(preset.layout);
  const font = CATALOGUE.find(({ id }) => id === preset.font);
  const drawn = drawing ? `${drawing.name}, ${shape?.name}` : 'No artwork';
  const says = `${drawn} · ${layout?.name ?? 'By hand'}`;
  const layouts = LAYOUT_GROUPS.find((one) => one.layouts.includes(preset.layout))?.name ?? '';
  const parts = [preset.name, group.name, says, layouts, font?.name, ...preset.uses];
  return {
    ...{ family: family ?? '', says, layouts },
    lettering: font?.tags ?? [],
    colours: coloursOf(preset.apply(ANY)),
    words: plain([...parts, ...(font?.tags ?? []), shape?.hint].join(' ')),
  };
}

const known = new Map<string, Facts>();
for (const group of PRESET_GROUPS) {
  for (const preset of group.presets) known.set(preset.id, look(preset, group));
}
/** Those of a person's own presets are worked out once for each of their states. */
const own = new WeakMap<Preset, Facts>();
export function factsOf(preset: Preset): Facts {
  const facts = known.get(preset.id) ?? own.get(preset);
  if (facts) return facts;
  const next = look(preset, { name: '' });
  own.set(preset, next);
  return next;
}

/** Styles that some title is set in, in the order of the font browser. */
export const LETTERING: readonly string[] = STYLES.map(({ tag }) => tag).filter((tag) =>
  [...known.values()].some(({ lettering }) => lettering.includes(tag)),
);

/**
 * The presets that fit a wish, in their collections, a person's own first.
 * Collections without any are left out.
 */
export function presetsFor(
  wish: PresetWish,
  mine: readonly PresetGroup[] = [],
): readonly PresetGroup[] {
  const typed = plain(wish.query).split(/\s+/).filter(Boolean);
  const fits = (preset: Preset) => {
    const facts = factsOf(preset);
    return (
      (wish.drawing === null || facts.family === wish.drawing) &&
      (wish.layouts === null || facts.layouts === wish.layouts) &&
      (wish.lettering === null || facts.lettering.includes(wish.lettering)) &&
      (wish.colour === null || facts.colours.includes(wish.colour)) &&
      (wish.use === null || preset.uses.includes(wish.use)) &&
      typed.every((word) => facts.words.includes(word))
    );
  };
  return [...mine, ...PRESET_GROUPS]
    .filter(({ id }) => wish.collection === null || id === wish.collection)
    .map((group) => ({ ...group, presets: group.presets.filter(fits) }))
    .filter(({ presets }) => presets.length > 0);
}
