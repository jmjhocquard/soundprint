import { FontError, OpenFont } from '../text/engine.ts';
import type { CatalogueFace, CatalogueFamily, FontAxis } from './catalogue.ts';
import { unpackFont } from './container.ts';

/** What the names in a font are numbered. https://learn.microsoft.com/typography/opentype/spec/name */
const NAME = {
  ...{ family: 1, style: 2, foundry: 8, designer: 9, licence: 13, licenceUrl: 14 },
  ...{ typoFamily: 16, typoStyle: 17 },
} as const;

/** Files larger than this are refused before they are read. */
export const MOST_FONT_BYTES = 40 * 1024 * 1024;

/** Starts the id of a family that a person brought along. */
export const LOCAL = 'local:';
export const isLocal = (id: string): boolean => id.startsWith(LOCAL);

const AXIS_NAMES: Readonly<Record<string, string>> = {
  ...{ wght: 'Weight', wdth: 'Width', opsz: 'Optical size', slnt: 'Slant', ital: 'Italic' },
};

/** The table of an unpacked font that holds its weight, its width and whether it slopes. */
function classOf(bytes: ArrayBuffer): { weight: number; width: number; italic: boolean } {
  const view = new DataView(bytes);
  const count = view.getUint16(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    if (at + 16 > view.byteLength) break;
    // "OS/2"
    if (view.getUint32(at) !== 0x4f532f32) continue;
    const table = view.getUint32(at + 8);
    if (table + 64 > view.byteLength) break;
    const weight = view.getUint16(table + 4);
    const width = [50, 62.5, 75, 87.5, 100, 112.5, 125, 150, 200][view.getUint16(table + 6) - 1];
    return {
      // Old fonts count from 1 to 9.
      weight: Math.min(1000, Math.max(1, weight < 10 ? weight * 100 : weight)) || 400,
      width: width ?? 100,
      italic: (view.getUint16(table + 62) & 1) === 1,
    };
  }
  return { weight: 400, width: 100, italic: false };
}

/** Whether everything that the font lists as its contents is in the file. */
function isWhole(bytes: ArrayBuffer): boolean {
  const view = new DataView(bytes);
  const count = view.getUint16(4);
  if (count === 0 || 12 + count * 16 > view.byteLength) return false;
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    if (view.getUint32(at + 8) + view.getUint32(at + 12) > view.byteLength) return false;
  }
  return true;
}

/** Letters by which a script is known to be there. */
const SCRIPTS: Readonly<Record<string, string>> = {
  latin: 'AZaz09',
  'latin-western': 'ÀÉÖßñç',
  'latin-central': 'ĄČĘŁŐŽ',
  vietnamese: 'ẠỐỮỹ',
  cyrillic: 'ЖЯбю',
  greek: 'ΩΣαω',
  hebrew: 'אשת',
  arabic: 'ابن',
  devanagari: 'अकह',
  japanese: 'あア日',
  korean: '가힣',
  thai: 'กฮ',
};

export interface LocalFont {
  family: CatalogueFamily;
  face: CatalogueFace;
  font: OpenFont;
  /** Unpacked, for a browser to show it. */
  bytes: ArrayBuffer;
}

/**
 * Reads a font file that a person chose. It never leaves this computer.
 * Throws a `FontError` that says what is wrong with it.
 */
export async function readLocalFont(file: File): Promise<LocalFont> {
  if (file.size > MOST_FONT_BYTES) throw new FontError('This font is too large.');
  const bytes = await unpackFont(await file.arrayBuffer());
  // HarfBuzz would open one that was cut short, and print its last letters as nothing.
  if (!isWhole(bytes)) throw new FontError('This font file is damaged.');
  let font: OpenFont;
  try {
    font = new OpenFont(bytes);
  } catch (error) {
    if (error instanceof FontError) throw error;
    throw new FontError('This file is not a font that can be read.');
  }
  const { weight, width, italic } = classOf(bytes);
  const stem = file.name.replace(/\.[^.]+$/, '') || 'Font';
  const name = (font.name(NAME.typoFamily) || font.name(NAME.family) || stem).slice(0, 120);
  const style = (font.name(NAME.typoStyle) || font.name(NAME.style)).slice(0, 80);
  const covers = (letters: string) =>
    [...letters].every((letter) => font.covers(letter.codePointAt(0) as number));
  const axes: FontAxis[] = font.axes.map(({ tag, min, start, max }) => ({
    ...{ tag, min, max, default: start, name: AXIS_NAMES[tag] ?? tag },
  }));
  const heavy = axes.find(({ tag }) => tag === 'wght');
  const face: CatalogueFace = {
    // A font that can take every weight has none of its own.
    ...(!heavy && { weight }),
    ...(width !== 100 && !axes.some(({ tag }) => tag === 'wdth') && { width }),
    ...(italic && { italic }),
    ...(style && { name: style }),
    ...(axes.length > 0 && { axes }),
    files: [file.name],
    bytes: file.size,
  };
  const designer = font.name(NAME.designer).slice(0, 200);
  const family: CatalogueFamily = {
    id: `${LOCAL}${name}`,
    name,
    faces: [face],
    designers: designer ? [designer] : [],
    foundry: font.name(NAME.foundry).slice(0, 200) || undefined,
    independent: false,
    tags: [],
    licence: font.name(NAME.licence).slice(0, 600),
    sourceUrl: '',
    show: { italic, axes: {} },
    scripts: Object.keys(SCRIPTS).filter((script) => covers(SCRIPTS[script] as string)),
    missingWestern: '',
    symbols: !covers('AZaz'),
    axes: [],
    weights: heavy ? weightsIn(heavy) : {},
    features: [...font.features].filter((tag) =>
      /^(ss\d\d|[dh]?lig|calt|case|[lopt]num|zero|frac|smcp|c2sc|swsh|salt|titl)$/.test(tag),
    ),
    featureNames: {},
  };
  return { family, face, font, bytes };
}

const WEIGHTS = { Thin: 100, Light: 300, Regular: 400, Medium: 500, Bold: 700, Black: 900 };
const weightsIn = ({ min, max }: FontAxis) =>
  Object.fromEntries(
    Object.entries(WEIGHTS).filter(([, weight]) => weight >= min && weight <= max),
  );

const alike = (a: CatalogueFace, b: CatalogueFace) =>
  a.weight === b.weight &&
  a.width === b.width &&
  Boolean(a.italic) === Boolean(b.italic) &&
  a.name === b.name;

/** Another file of a family that is here already joins it. The same cut again takes its place. */
export function joined(known: CatalogueFamily | undefined, next: CatalogueFamily): CatalogueFamily {
  if (!known) return next;
  const [face] = next.faces;
  const others = known.faces.filter((own) => !alike(own, face));
  const faces = [...others, face].sort((a, b) => (a.weight ?? 400) - (b.weight ?? 400));
  return {
    ...next,
    faces: faces as unknown as CatalogueFamily['faces'],
    features: [...new Set([...known.features, ...next.features])],
    weights: { ...known.weights, ...next.weights },
    scripts: known.scripts.filter((script) => next.scripts.includes(script)),
  };
}
