import data from './catalogue.json';
import type { FontFace, FontFamily } from './library.ts';

/** Written by `scripts/fonts/build.py`. Change `scripts/fonts/sources.json` instead of the JSON. */

export interface FontAxis {
  tag: string;
  name: string;
  min: number;
  default: number;
  max: number;
}

export interface CatalogueFace extends FontFace {
  /** What the designer calls this cut, where that is not just its weight. */
  name?: string | undefined;
  /** Size of the download. */
  bytes: number;
  /** Where this face has other ranges than its family. */
  axes?: readonly FontAxis[] | undefined;
}

export interface CatalogueFamily extends FontFamily {
  faces: readonly [CatalogueFace, ...CatalogueFace[]];
  /** The family this is one drawing of, such as Blackout for Blackout Midnight. */
  group?: string | undefined;
  designers: readonly string[];
  /** Missing where a designer publishes alone. */
  foundry?: string | undefined;
  independent: boolean;
  tags: readonly string[];
  licence: string;
  sourceUrl: string;
  /** The cut its name is drawn in: the one that shows best what it is. */
  show: { italic: boolean; axes: Readonly<Record<string, number>> };
  scripts: readonly string[];
  /** Letters and signs of Western Europe that some face of it lacks. */
  missingWestern: string;
  /** It has pictures and no letters. */
  symbols: boolean;
  axes: readonly FontAxis[];
  /** Weights with a name, light to heavy. Empty where there is only one. */
  weights: Readonly<Record<string, number>>;
  /** OpenType features worth a switch. One that only some faces have is listed too. */
  features: readonly string[];
  featureNames: Readonly<Record<string, string>>;
}

interface Row {
  id: string;
  name: string;
  group?: string;
  designers: string[];
  foundry: string | null;
  tier: string;
  tags: string[];
  licence: string;
  sourceUrl: string;
  show?: Record<string, number>;
  scripts: string;
  alphabet?: boolean;
  missingWestern?: string;
  axes?: FontAxis[];
  weights?: Record<string, number>;
  features?: string;
  featureNames?: Record<string, string>;
  cap?: number;
  loose?: string;
  faces: CatalogueFace[];
}

const words = (line = '') => line.split(' ').filter(Boolean);

/** Paths of files are relative to `fonts/`. */
export const CATALOGUE: readonly CatalogueFamily[] = (data as unknown as Row[]).map(
  ({ alphabet, foundry, tier, loose, show: { italic = 0, ...axes } = {}, ...row }) => ({
    ...row,
    show: { italic: italic === 1, axes },
    faces: row.faces as [CatalogueFace, ...CatalogueFace[]],
    foundry: foundry ?? undefined,
    independent: tier === 'independent',
    scripts: words(row.scripts),
    missingWestern: row.missingWestern ?? '',
    symbols: alphabet === false,
    axes: row.axes ?? [],
    weights: row.weights ?? {},
    features: words(row.features),
    featureNames: row.featureNames ?? {},
    loose: loose === undefined ? undefined : new RegExp(loose),
  }),
);

/** The name of a family drawn in its own letters, relative to `fonts/`. */
export const specimenOf = (family: FontFamily): string => `${family.id}/name.svg`;

/** Stands in for a font that cannot be had, so it is one that has every common letter. */
const STAND_IN = 'schibsted-grotesk';

/** All families, the stand-in first, as `FontLibrary` wants them. */
export const FAMILIES: readonly [CatalogueFamily, ...CatalogueFamily[]] = [
  CATALOGUE.find(({ id }) => id === STAND_IN) as CatalogueFamily,
  ...CATALOGUE.filter(({ id }) => id !== STAND_IN),
];
