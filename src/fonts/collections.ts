import type { CatalogueFamily } from './catalogue.ts';

/** What a family is called after in lists, in the order they are shown. */
export const STYLES: readonly { tag: string; says: string }[] = [
  { tag: 'Swiss typography', says: 'Even, neutral and exact.' },
  { tag: 'Modern grotesque', says: 'Sans serifs of today, plain to peculiar.' },
  { tag: 'Geometric', says: 'Built from circles and straight lines.' },
  { tag: 'Minimalist', says: 'Quiet faces that leave room.' },
  { tag: 'Condensed', says: 'Tall and narrow, for large titles.' },
  { tag: 'Extended', says: 'Wide, for few words.' },
  { tag: 'Brutalist', says: 'Heavy, blunt and loud.' },
  { tag: 'Stencil', says: 'Cut as if to be sprayed through.' },
  { tag: 'Editorial serif', says: 'Serifs of books and magazines.' },
  { tag: 'Modernist', says: 'After the twenties and thirties.' },
  { tag: 'Art Nouveau', says: 'Plants, curves and posters around 1900.' },
  { tag: 'Retro', says: 'Signs, sleeves and screens of the past.' },
  { tag: 'Blackletter', says: 'Broken letters, old and new.' },
  { tag: 'Handwritten', says: 'Pen, brush and marker.' },
  { tag: 'Organic', says: 'Soft, grown or melted.' },
  { tag: 'Monospace', says: 'Every letter equally wide.' },
  { tag: 'Bitmap', says: 'Drawn in pixels.' },
  { tag: 'Techno', says: 'Machines, interfaces and flyers.' },
  { tag: 'Futuristic', says: 'How the future used to look.' },
  { tag: 'Japanese-inspired', says: 'With Japanese letters or after them.' },
  { tag: 'Experimental display', says: 'Letters that try something.' },
];

export const SCRIPT_NAMES: Readonly<Record<string, string>> = {
  latin: 'Latin, basic',
  'latin-western': 'Western European',
  'latin-central': 'Central European',
  ...{ vietnamese: 'Vietnamese', cyrillic: 'Cyrillic', greek: 'Greek', japanese: 'Japanese' },
  ...{ hebrew: 'Hebrew', devanagari: 'Devanagari', korean: 'Korean', arabic: 'Arabic' },
  ...{ armenian: 'Armenian', tifinagh: 'Tifinagh', thai: 'Thai', tamil: 'Tamil' },
  ...{ bengali: 'Bengali', georgian: 'Georgian', gujarati: 'Gujarati' },
  'chinese-simplified': 'Chinese, simplified',
};

/** Two families that go together: one for titles, one for the small print. */
export interface Pairing {
  title: string;
  text: string;
  why: string;
}

export const PAIRINGS: readonly Pairing[] = [
  { title: 'big-shoulders', text: 'ibm-plex-mono', why: 'A factory gate and its timetable.' },
  { title: 'gloock', text: 'instrument-sans', why: 'High contrast over a calm sans.' },
  { title: 'bodoni', text: 'jost', why: 'Hairlines against plain geometry.' },
  { title: 'anton', text: 'space-mono', why: 'A loud poster with typed notes.' },
  { title: 'le-murmure', text: 'spectral', why: 'A narrow voice and a bookish one.' },
  { title: 'pilowlava', text: 'space-grotesk', why: 'Molten letters, cool captions.' },
  { title: 'basteleur', text: 'eb-garamond', why: 'Fairground wood type and old book type.' },
  { title: 'league-gothic', text: 'goudy-bookletter-1911', why: 'A playbill of about 1910.' },
  { title: 'unbounded', text: 'manrope', why: 'Round and wide over round and small.' },
  { title: 'mattone', text: 'dm-mono', why: 'Bricks, then their measurements.' },
  { title: 'departure-mono', text: 'geist', why: 'An old terminal in a new office.' },
  { title: 'abril-fatface', text: 'work-sans', why: 'A magazine cover and its coverlines.' },
  { title: 'grenze-gotisch', text: 'ibm-plex-sans', why: 'Blackletter kept in order.' },
  { title: 'limelight', text: 'josefin-sans', why: 'A cinema of the thirties.' },
  { title: 'dela-gothic-one', text: 'zen-kurenaido', why: 'A heavy brush and a light pen.' },
  { title: 'syne', text: 'inter', why: 'An art space and its opening hours.' },
  { title: 'facade', text: 'fragment-mono', why: 'Shutters over a parts list.' },
  { title: 'mazius-display', text: 'archivo', why: 'Theatre above, facts below.' },
  { title: 'bricolage-grotesque', text: 'newsreader', why: 'Friendly headline, serious page.' },
  { title: 'jacquard-24', text: 'courier-prime', why: 'Woven letters with a typed label.' },
  { title: 'poiret-one', text: 'raleway', why: 'Thin deco lines, thin modern ones.' },
  { title: 'rubik-glitch', text: 'jetbrains-mono', why: 'A broken signal and its log.' },
  { title: 'fraunces', text: 'dm-sans', why: 'Soft old style with a clean partner.' },
  { title: 'savate', text: 'work-sans', why: 'One odd voice is enough.' },
];

/** The families that are said to go with this one, and why. */
export const partnersOf = (id: string): { id: string; why: string; pairing: Pairing }[] =>
  PAIRINGS.flatMap((pairing) =>
    pairing.title === id || pairing.text === id
      ? [{ id: pairing.title === id ? pairing.text : pairing.title, why: pairing.why, pairing }]
      : [],
  );

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const known = new WeakMap<CatalogueFamily, string>();
function wordsOf(family: CatalogueFamily): string {
  let words = known.get(family);
  if (words === undefined) {
    const { name, designers, foundry, tags } = family;
    words = plain([name, foundry, ...designers, ...tags].filter(Boolean).join(' '));
    known.set(family, words);
  }
  return words;
}

/** Every word typed has to be somewhere in the name, the makers or the styles. */
export const matches = (family: CatalogueFamily, query: string): boolean => {
  const words = wordsOf(family);
  return plain(query)
    .split(/\s+/)
    .every((word) => words.includes(word));
};

export type Shelf = 'all' | 'liked' | 'recent' | 'own' | 'independent' | 'variable' | 'pairs';

export interface Wish {
  query: string;
  shelf: Shelf;
  /** A style, or none. */
  tag: string | null;
  foundry: string | null;
  script: string | null;
}

export const NO_WISH: Wish = { query: '', shelf: 'all', tag: null, foundry: null, script: null };

export interface Taste {
  liked: readonly string[];
  /** The last one used comes first. */
  recent: readonly string[];
}

const PAIRED = new Set(PAIRINGS.flatMap(({ title, text }) => [title, text]));

/** Families that fit a wish. All keep the order they are given in, except the ones used last. */
export function choose(
  families: readonly CatalogueFamily[],
  { query, shelf, tag, foundry, script }: Wish,
  { liked, recent }: Taste,
): CatalogueFamily[] {
  const on: Record<Shelf, (family: CatalogueFamily) => boolean> = {
    all: () => true,
    liked: ({ id }) => liked.includes(id),
    recent: ({ id }) => recent.includes(id),
    own: ({ id }) => id.startsWith('local:'),
    independent: ({ independent }) => independent,
    variable: ({ axes, faces }) => axes.length > 0 || faces.some((face) => face.axes?.length),
    pairs: ({ id }) => PAIRED.has(id),
  };
  const found = families.filter(
    (family) =>
      on[shelf](family) &&
      (tag === null || family.tags.includes(tag)) &&
      (foundry === null || family.foundry === foundry) &&
      (script === null || family.scripts.includes(script)) &&
      matches(family, query),
  );
  return shelf === 'recent'
    ? found.sort((a, b) => recent.indexOf(a.id) - recent.indexOf(b.id))
    : found;
}

/** Foundries with several families, by name. */
export function foundriesOf(families: readonly CatalogueFamily[], least = 2) {
  const count = new Map<string, number>();
  for (const { foundry } of families) {
    if (foundry) count.set(foundry, (count.get(foundry) ?? 0) + 1);
  }
  return [...count]
    .filter(([, many]) => many >= least)
    .map(([name, many]) => ({ name, many }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}
