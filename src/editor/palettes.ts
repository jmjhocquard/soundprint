import type { SoundMap } from '../audio/soundmap.ts';
import { BANDS, COLUMNS } from '../audio/soundmap.ts';
import {
  contrast,
  fromOklch,
  luminance,
  mix,
  type Resolved,
  resolveColour,
  type Triple,
  toOklab,
  toOklch,
} from '../doc/colour.ts';
import type { NamedPalette } from '../doc/palettes.ts';
import type { Colour, Doc, Palette, Stop } from '../doc/types.ts';
import type { Raster } from '../output/rasters.ts';
import { MOST_INKS } from './page.ts';
import { readSwatches } from './swatches.ts';

/** Where the colours of a sheet can come from, apart from a person who picks them one by one. */

type Colours = Omit<Palette, 'id'>;
const solid = (hex: string): Resolved => ({ hex, alpha: 1 });

export const setPalette = (doc: Doc, { id, paper, inks }: Palette): Doc => ({
  ...doc,
  palette: { id, paper: paper.toLowerCase(), inks: inks.map((ink) => ink.toLowerCase()) },
});

/** An ink that words can be read in. Small letters need this much. */
export const LEAST_CONTRAST = 4.5;

/** The nearest colour of the same hue that can be read on the paper. */
export function readable(ink: string, paper: string): string {
  if (contrast(ink, paper) >= LEAST_CONTRAST) return ink;
  const [light, chroma, hue] = toOklch(ink);
  // Towards whichever end leaves more room.
  const way = contrast('#000000', paper) > contrast('#ffffff', paper) ? -1 : 1;
  for (let step = 1; step <= 100; step++) {
    const { hex } = fromOklch([light + (way * step) / 100, chroma, hue]);
    if (contrast(hex, paper) >= LEAST_CONTRAST) return hex;
  }
  return way < 0 ? '#000000' : '#ffffff';
}

export type Tones = 1 | 2 | 3;

/**
 * The same number of inks from only one, two or three of them. The others
 * become steps in between, so everything on the sheet keeps an ink of its own.
 */
export function toned({ paper, inks }: Colours, tones: Tones): Colours {
  const main = inks[0] as string;
  const [light, chroma, hue] = toOklch(main);
  // A palette that has too few gets the colours opposite its main ink.
  const extra = [150, 210].map(
    (turn) => fromOklch([(light + 0.62) / 2, Math.max(0.12, chroma), hue + turn]).hex,
  );
  const base = [...inks.slice(0, tones), ...extra].slice(0, tones);
  const many = Math.max(3, inks.length);
  if (tones === 1) {
    return {
      paper,
      inks: Array.from(
        { length: many },
        (_, i) => mix(solid(main), solid(paper), (i / (many - 1)) * 0.68).hex,
      ),
    };
  }
  const gaps = tones - 1;
  const between = Array.from({ length: many - tones }, (_, i) => {
    // They go into the gaps in turn, and share each one evenly.
    const gap = i % gaps;
    const here = Math.ceil((many - tones - gap) / gaps);
    const share = (Math.floor(i / gaps) + 1) / (here + 1);
    return mix(solid(base[gap] as string), solid(base[gap + 1] as string), share).hex;
  });
  return { paper, inks: [...base, ...between] };
}

/** Puts one ink in the place of the main one, and that one in its place. */
export function makeMain(doc: Doc, index: number): Doc {
  const { paper, inks } = doc.palette;
  const [first, chosen] = [inks[0], inks[index]];
  if (!first || !chosen || index === 0) return doc;
  return {
    ...doc,
    palette: {
      ...{ id: 'custom', paper },
      inks: inks.map((ink, i) => (i === 0 ? chosen : i === index ? first : ink)),
    },
  };
}

/**
 * Colours in any order become a sheet: `paper` lies underneath, what stands
 * out most from it is the main ink, and the rest follow as they were given.
 */
function arranged(paper: string, others: readonly string[]): Colours {
  const rest = [...new Set(others)].filter((hex) => hex !== paper).slice(0, MOST_INKS);
  const main = rest.reduce<string | null>(
    (best, hex) => (!best || contrast(hex, paper) > contrast(best, paper) ? hex : best),
    null,
  );
  if (!main) return { paper, inks: [readable(paper, paper)] };
  return { paper, inks: [readable(main, paper), ...rest.filter((hex) => hex !== main)] };
}

const distance = (a: Triple, b: Triple) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** As many pixels as are looked at. More would find the same colours. */
const SAMPLES = 12_000;
const CLUSTERS = 7;
/** Two colours nearer than this are one, in OKLab. */
const ALIKE = 0.075;

/**
 * The colours that a picture is made of, by how they look and not by their
 * numbers. The same picture always gives the same ones. Null when nothing of
 * it can be seen.
 */
export function fromPicture({ data }: Raster): Colours | null {
  const step = Math.max(1, Math.floor(data.length / 4 / SAMPLES));
  const seen = new Map<string, number>();
  for (let i = 0; i < data.length; i += step * 4) {
    if ((data[i + 3] as number) < 128) continue;
    // Colours that differ by less than anyone sees count together.
    const hex = `#${[0, 1, 2]
      .map((c) => (((data[i + c] as number) & 0xf8) | 4).toString(16).padStart(2, '0'))
      .join('')}`;
    seen.set(hex, (seen.get(hex) ?? 0) + 1);
  }
  const points = [...seen].map(([hex, many]) => ({ at: toOklab(hex), many }));
  if (points.length === 0) return null;
  // The commonest colour first, then always the one farthest from all chosen, if it is not a speck.
  const total = points.reduce((sum, { many }) => sum + many, 0);
  const centres: Triple[] = [
    points.reduce((best, point) => (point.many > best.many ? point : best)).at,
  ];
  while (centres.length < CLUSTERS) {
    let [far, best]: [Triple | null, number] = [null, 0];
    for (const { at, many } of points) {
      const away = Math.min(...centres.map((centre) => distance(centre, at)));
      const worth = away * Math.min(1, (many / total) * 400) ** 0.5;
      if (away > ALIKE && worth > best) [far, best] = [at, worth];
    }
    if (!far) break;
    centres.push(far);
  }
  let shares = centres.map(() => 0);
  for (let round = 0; round < 12; round++) {
    const sums = centres.map(() => [0, 0, 0, 0] as [number, number, number, number]);
    for (const { at, many } of points) {
      let nearest = 0;
      centres.forEach((centre, i) => {
        if (distance(centre, at) < distance(centres[nearest] as Triple, at)) nearest = i;
      });
      const sum = sums[nearest] as [number, number, number, number];
      for (const c of [0, 1, 2] as const) sum[c] += at[c] * many;
      sum[3] += many;
    }
    sums.forEach(([l, a, b, many], i) => {
      if (many > 0) centres[i] = [l / many, a / many, b / many];
    });
    shares = sums.map(([, , , many]) => many / total);
  }
  const found = centres
    .map((at, i) => ({ at, share: shares[i] as number }))
    .filter(({ share }) => share > 0.004)
    .sort((a, b) => b.share - a.share);
  const kept: typeof found = [];
  for (const one of found) {
    if (kept.every(({ at }) => distance(at, one.at) > ALIKE)) kept.push(one);
  }
  const hexes = kept.map(
    ({ at: [l, a, b] }) =>
      fromOklch([l, Math.hypot(a, b), (Math.atan2(b, a) * 180) / Math.PI + 360]).hex,
  );
  const [paper, ...others] = hexes as [string, ...string[]];
  // Strong colours are what one remembers of a picture.
  others.sort((a, b) => toOklch(b)[1] - toOklch(a)[1]);
  return arranged(paper, others);
}

const mean = (values: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i] as number;
  return values.length ? sum / values.length : 0;
};

/** Lightness and strength of the paper, and how far the other inks are from the first hue. */
const SCHEMES = [
  { paper: [0.94, 0.02], turns: [0, 180, 40], light: [0.34, 0.6, 0.7] },
  { paper: [0.22, 0.045], turns: [40, 0, 200], light: [0.92, 0.7, 0.72] },
  { paper: [0.8, 0.11], turns: [180, 200, 0], light: [0.24, 0.5, 0.97] },
  { paper: [0.96, 0.01], turns: [30, 0, 330], light: [0.3, 0.62, 0.76] },
  { paper: [0.4, 0.11], turns: [0, 60, 180], light: [0.96, 0.82, 0.74] },
  { paper: [0.87, 0.06], turns: [240, 120, 0], light: [0.28, 0.52, 0.6] },
] as const;
export const SOUND_SCHEMES = SCHEMES.length;

/**
 * Colours worked out from a sound: the strongest note gives the hue, tones
 * make them strong and noise makes them grey, bright sounds make them lighter.
 * That is a rule somebody made up. Sound has no colours of its own.
 */
export function fromSound(map: SoundMap, scheme: number): Colours {
  const notes = Array.from({ length: 12 }, (_, note) => {
    let sum = 0;
    for (let c = 0; c < COLUMNS; c++) sum += map.chroma[c * 12 + note] ?? 0;
    return sum;
  });
  const strongest = notes.indexOf(Math.max(...notes));
  const hue = strongest * 30 + 25;
  const tonal = 1 - Math.min(1, mean(map.noisiness ?? []) * 1.4);
  const high = mean(map.spectrum.filter((_, i) => i % BANDS >= (BANDS * 2) / 3));
  const {
    paper: ground,
    turns,
    light,
  } = SCHEMES[
    ((Math.round(scheme) % SCHEMES.length) + SCHEMES.length) % SCHEMES.length
  ] as (typeof SCHEMES)[number];
  const lift = Math.min(0.05, high * 0.12);
  const strong = 0.05 + 0.15 * tonal;
  const paper = fromOklch([
    Math.min(0.97, ground[0] + lift),
    ground[1] * (0.35 + tonal * 0.9),
    hue,
  ]).hex;
  const inks = turns.map(
    (turn, i) =>
      fromOklch([(light[i] as number) + lift / 2, i ? strong : strong / 2, hue + turn]).hex,
  );
  return { paper, inks: [readable(inks[0] as string, paper), ...inks.slice(1)] };
}

const long = (hex: string) =>
  `#${hex.length === 3 ? hex.replace(/./g, '$&$&') : hex.slice(0, 6)}`.toLowerCase();
/** With or without doubled digits, and with a share of see-through that is left out. */
const HEX = /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i;
const MOST_READ = 200;
const MOST_NAME = 60;

function readOne(raw: unknown, name: string): NamedPalette | null {
  const given = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const called = typeof given.name === 'string' ? given.name.trim().slice(0, MOST_NAME) : '';
  const hexes = (value: unknown) =>
    (Array.isArray(value) ? value : [])
      .slice(0, MOST_READ)
      .filter((hex): hex is string => typeof hex === 'string' && HEX.test(hex))
      .map((hex) => long(hex.slice(1)));
  const [paper] = hexes([given.paper]);
  const inks = hexes(given.inks).slice(0, MOST_INKS);
  if (paper && inks.length > 0) return { id: 'custom', name: called || name, paper, inks };
  const list = hexes(Array.isArray(raw) ? raw : (given.colors ?? given.colours));
  return fromList(list, called || name);
}

/** A bare list of colours: the lightest is the paper. */
function fromList(list: readonly string[], name: string): NamedPalette | null {
  const all = [...new Set(list)].slice(0, MOST_INKS + 1);
  if (all.length < 2) return null;
  const paper = all.reduce((best, hex) => (luminance(hex) > luminance(best) ? hex : best));
  return { id: 'custom', name, ...arranged(paper, all) };
}

/**
 * Palettes from a file or from pasted words: what this app writes, any JSON
 * with lists of colours, a GIMP palette, CSS, or the address of a palette.
 * Empty when there are none.
 */
export function readPalettes(text: string, name = 'Imported'): NamedPalette[] {
  if (text.length > 2_000_000) return [];
  try {
    const raw = JSON.parse(text) as { palettes?: unknown } | null;
    const list = Array.isArray(raw?.palettes)
      ? raw.palettes
      : Array.isArray(raw) && raw.some((one) => typeof one === 'object')
        ? raw
        : [raw];
    return list.slice(0, MOST_READ).flatMap((one, i) => {
      const read = readOne(one, list.length > 1 ? `${name} ${i + 1}` : name);
      return read ? [read] : [];
    });
  } catch {
    // It is not JSON.
  }
  if (/^\s*GIMP Palette/i.test(text)) {
    const called = /^Name:\s*(.+)$/im.exec(text)?.[1]?.trim().slice(0, MOST_NAME);
    const rows = [...text.matchAll(/^[ \t]*(\d{1,3})[ \t]+(\d{1,3})[ \t]+(\d{1,3})(?=\s|$)/gm)];
    const hexes = rows.slice(0, MOST_READ).flatMap(([, ...parts]) => {
      const values = parts.slice(0, 3).map(Number);
      return values.some((value) => value > 255)
        ? []
        : [`#${values.map((value) => value.toString(16).padStart(2, '0')).join('')}`];
    });
    const read = fromList(hexes, called || name);
    return read ? [read] : [];
  }
  const marked = [...text.matchAll(/#([\da-f]{8}|[\da-f]{6}|[\da-f]{3})(?![\da-z])/gi)];
  // Addresses write colours without a sign: `264653-2a9d8f-e9c46a`.
  const chain = /(?:^|[/\s])((?:[\da-f]{6}-)+[\da-f]{6})(?![\da-z])/i.exec(text);
  const hexes = marked.length
    ? marked.map(([, hex]) => long(hex as string))
    : (chain?.[1]?.split('-') ?? []).map(long);
  const read = fromList(hexes.slice(0, MOST_READ), name);
  return read ? [read] : [];
}

/** Palettes from the bytes of a file: Adobe swatches, or anything `readPalettes` reads. */
export function readPaletteFile(bytes: ArrayBuffer, name: string): NamedPalette[] {
  if (bytes.byteLength > 2_000_000) return [];
  const groups = readSwatches(bytes);
  if (!groups) return readPalettes(new TextDecoder().decode(bytes), name);
  return groups.slice(0, MOST_READ).flatMap((group) => {
    const read = fromList(group.colours, group.name.trim().slice(0, MOST_NAME) || name);
    return read ? [read] : [];
  });
}

export const writePalettes = (palettes: readonly NamedPalette[]): string =>
  `${JSON.stringify(
    { palettes: palettes.map(({ name, paper, inks }) => ({ name, paper, inks })) },
    null,
    2,
  )}\n`;

/** A gradient to start from. Those made of palette colours follow the palette. */
export interface Ramp {
  id: string;
  name: string;
  hint: string;
  stops(palette: Palette, from: Colour): readonly Stop[];
}

const even = (colours: readonly Colour[]): Stop[] =>
  colours.map((colour, i) => ({
    at: Math.round((i / Math.max(1, colours.length - 1)) * 1000) / 1000,
    colour,
  }));
const shifted = (from: Colour, palette: Palette, change: (lch: Triple) => Triple): string =>
  fromOklch(change(toOklch(resolveColour(from, palette).hex))).hex;

export const RAMPS: readonly Ramp[] = [
  {
    ...{ id: 'inks', name: 'All inks', hint: 'Through every ink of the palette.' },
    stops: ({ inks }) =>
      even(inks.length > 1 ? inks.map((_, i) => `ink${i + 1}`) : ['ink1', 'paper']),
  },
  {
    ...{ id: 'paper', name: 'Into the paper', hint: 'From this colour to that of the sheet.' },
    stops: (_, from) => even([from === 'paper' ? 'ink1' : from, 'paper']),
  },
  {
    ...{ id: 'light', name: 'Dark to light', hint: 'One hue, from dark to light.' },
    stops: (palette, from) =>
      even(
        [0.25, 0.5, 0.75, 0.94].map((light) =>
          shifted(from, palette, ([, c, h]) => [light, light > 0.9 ? c * 0.4 : c, h]),
        ),
      ),
  },
  {
    ...{
      id: 'strength',
      name: 'Grey to strong',
      hint: 'One hue, from grey to as strong as it gets.',
    },
    stops: (palette, from) =>
      even(
        [0, 0.5, 1].map((share) =>
          shifted(from, palette, ([l, c, h]) => [
            Math.min(0.72, Math.max(0.45, l)),
            Math.max(0.2, c) * share,
            h,
          ]),
        ),
      ),
  },
  {
    ...{ id: 'hues', name: 'Around the hues', hint: 'All hues, starting from this one.' },
    stops: (palette, from) =>
      even(
        [0, 60, 120, 180, 240, 300].map((turn) =>
          shifted(from, palette, ([l, c, h]) => [
            Math.min(0.75, Math.max(0.5, l)),
            Math.max(0.13, c),
            h + turn,
          ]),
        ),
      ),
  },
  ...(
    [
      ['embers', 'Embers', '#1a0b12', '#7a1733', '#e2462b', '#ffb347', '#fff3c4'],
      ['dusk', 'Dusk', '#141a3c', '#5b3a86', '#d3627e', '#ffbf8f'],
      ['lagoon', 'Lagoon', '#06283d', '#0f6b7a', '#4fc0a8', '#e6f7c9'],
      ['petrol', 'Petrol', '#10131a', '#1f5a6b', '#8a4fa0', '#e08bb0', '#f5e6c8'],
      ['orchard', 'Orchard', '#1f3d1f', '#7c9a2c', '#f0c52e', '#e8662b'],
      ['x-ray', 'X-ray', '#05070d', '#24446e', '#8fb6d8', '#f6fbff'],
    ] as const
  ).map(
    ([id, name, ...colours]): Ramp => ({
      ...{ id, name, hint: 'Colours of its own, whatever the palette is.' },
      stops: () => even(colours),
    }),
  ),
];
