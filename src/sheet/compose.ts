import { type FamilyId, familyOf } from '../art/families.ts';
import type { Box } from '../art/geometry.ts';
import type { SoundMap } from '../audio/soundmap.ts';
import {
  type Fact,
  facts,
  formatChannels,
  formatDecibels,
  formatDuration,
  levelsOf,
} from './figures.ts';
import { type Blend, FACES, type Layout, type Matrix, type SheetNode } from './model.ts';
import { coloursOf, one, type Settings, sheetSize, TEMPLATES } from './options.ts';
import { type FittedTitle, fitTitle, placeTitle } from './title.ts';
import type { Typesetter } from './typesetter.ts';

const upright = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
/** Turned a quarter anticlockwise, so the words read up the sheet. */
const readingUp = (x: number, y: number): Matrix => [0, -1, 1, 0, x, y];

interface Words {
  width: number;
  height: number;
  /** Shorter side. */
  short: number;
  margin: number;
  wide: boolean;
  ink: string;
  paper: string;
  captionSize: number;
  /** Artist, note and, when asked for, the measured figures. */
  credits: string[];
  facts: Fact[];
  fit(box: { width: number; height: number; maxLines: number }): FittedTitle | null;
  caption(text: string, matrix: Matrix, width?: number, fill?: string): SheetNode[];
  captionWidth(text: string): number;
}

type Arrange = (words: Words) => { art: Box; nodes: SheetNode[] };

/** Sets the words and finds the frame for the artwork. Fast enough to run on every keystroke. */
export function compose(
  settings: Settings,
  map: SoundMap,
  soundName: string,
  type: Typesetter,
): Layout {
  const { width, height } = sheetSize(settings.format, settings.landscape);
  const { paper, inks } = coloursOf(settings);
  const short = Math.min(width, height);
  const captionSize = 0.0165 * short;
  const title = applyCase(settings.title.trim(), settings.titleCase);
  const measured = settings.facts ? facts(map, settings.range) : [];
  const line = (text: string) => type.line(text, 'caption', captionSize, FACES.caption.tracking);
  const words: Words = {
    width,
    height,
    short,
    margin: 0.055 * short,
    wide: width / height > 1.2,
    ink: inks[0],
    paper,
    captionSize,
    credits: [settings.artist.trim(), settings.note.trim()].filter(Boolean),
    facts: measured,
    fit: (box) => fitTitle(type, title, settings.voice, box, settings.titleSize / 100),
    caption: (text, matrix, room = Number.POSITIVE_INFINITY, fill = inks[0]) => {
      let shown = text;
      while (line(shown).width > room && shown.length > 4)
        shown = `${shown.slice(0, -2).trimEnd()}\u2026`;
      return shown ? [line(shown).place(matrix, fill)] : [];
    },
    captionWidth: (text) => line(text).width,
  };
  const { art, nodes } = ARRANGE[settings.template](words);
  const family = familyOf(settings.family as FamilyId);
  const form = one(family.forms, settings.form);
  const { peak, rms } = levelsOf(map, settings.range);
  return {
    width,
    height,
    paper,
    inks,
    blends: inks.map((ink) => (settings.overprint ? overprint(ink, paper) : 'normal')) as [
      Blend,
      Blend,
      Blend,
    ],
    art,
    nodes,
    title: settings.title.trim() || 'Untitled',
    description: `${family.name}, ${form.name}. Drawn from ${soundName}, ${formatDuration(map.duration)}, ${formatChannels(map.channels).toLowerCase()}, peak ${formatDecibels(peak)} dBFS, RMS ${formatDecibels(rms)} dBFS. ${one(TEMPLATES, settings.template).name} layout.`,
  };
}

/** Lengths and channel names explain themselves. Bare numbers need their label. */
const cell = ({ label, value }: Fact) =>
  label === 'Length' || label === 'Channels' || label === 'Pulse' ? value : `${label} ${value}`;

/** One line of captions, first flush left and last flush right. */
function row(words: Words, x: number, baseline: number, width: number): SheetNode[] {
  const { captionSize: size, captionWidth } = words;
  // Length, channels and peak, whatever would fit, so sheets of one series match.
  let items = [...words.credits, ...words.facts.slice(0, 3).map(cell)];
  const fits = (list: string[]) =>
    list.reduce((sum, text) => sum + captionWidth(text), 0) + (list.length - 1) * size * 1.6 <=
    width;
  // Figures give way before names do.
  while (items.length > 1 && !fits(items)) items = items.slice(0, -1);
  if (items.length === 1) return words.caption(items[0] as string, upright(x, baseline), width);
  const used = items.reduce((sum, text) => sum + captionWidth(text), 0);
  const gap = (width - used) / (items.length - 1);
  let at = x;
  return items.flatMap((text) => {
    const placed = words.caption(text, upright(at, baseline));
    at += captionWidth(text) + gap;
    return placed;
  });
}

/** Captions one under another. `up` builds from the last baseline upwards. */
function stack(words: Words, items: string[], x: number, y: number, width: number, up = false) {
  const step = words.captionSize * FACES.caption.leading;
  const lines = items.flatMap((text) => wrap(words, text, width));
  return lines.flatMap((text, i) =>
    words.caption(text, upright(x, up ? y - (lines.length - 1 - i) * step : y + i * step), width),
  );
}

/** One line, or two when that saves words from being cut. */
function wrap({ captionWidth }: Words, text: string, width: number): string[] {
  if (captionWidth(text) <= width) return [text];
  const parts = text.split(' ');
  // The most even break, among those that leave the first line whole.
  let best: string[] = [text];
  let least = Number.POSITIVE_INFINITY;
  for (let cut = 1; cut < parts.length; cut++) {
    const lines = [parts.slice(0, cut).join(' '), parts.slice(cut).join(' ')];
    const [first, second] = lines.map(captionWidth) as [number, number];
    if (first <= width && Math.max(first, second) < least) {
      least = Math.max(first, second);
      best = lines;
    }
  }
  return best;
}

const capOf = (words: Words) => words.captionSize * FACES.caption.cap;
const lineOf = (words: Words) => words.captionSize * FACES.caption.leading;

const ARRANGE: Record<Settings['template'], Arrange> = {
  bare: ({ width, height }) => ({ art: { x: 0, y: 0, width, height }, nodes: [] }),

  plate: (words) => {
    const { width, height, margin, wide, short, captionSize } = words;
    if (wide) {
      const artWidth = width * 0.62;
      const x = margin + artWidth + margin;
      const room = width - x - margin;
      const title = words.fit({ width: room, height: height * 0.42, maxLines: 4 });
      const items = [...words.credits, ...words.facts.map(cell)];
      return {
        art: { x: margin, y: margin, width: artWidth, height: height - margin * 2 },
        nodes: [
          ...stack(words, items, x, margin + capOf(words), room),
          ...(title
            ? placeTitle(title, upright(x, height - margin - title.height), words.ink)
            : []),
        ],
      };
    }
    const title = words.fit({ width: width - margin * 2, height: height * 0.17, maxLines: 2 });
    const captions = words.credits.length + words.facts.length > 0;
    const titleTop = title
      ? height - margin - title.height - Math.max(0, title.depth - margin * 0.45)
      : height - margin;
    const captionLine = titleTop - (title ? short * 0.036 : 0);
    const foot = captions ? captionLine - captionSize * 1.7 : titleTop - (title ? short * 0.04 : 0);
    return {
      art: { x: margin, y: margin, width: width - margin * 2, height: foot - margin },
      nodes: [
        ...(captions ? row(words, margin, captionLine, width - margin * 2) : []),
        ...(title ? placeTitle(title, upright(margin, titleTop), words.ink) : []),
      ],
    };
  },

  masthead: (words) => {
    const { width, height, margin, wide, short, captionSize } = words;
    if (wide) {
      const items = [...words.credits, ...words.facts.map(cell)].slice(0, 6);
      const longest = items.reduce((most, text) => Math.max(most, words.captionWidth(text)), 0);
      // The captions take the corner at the end of the title's line.
      const column = items.length > 0 ? Math.min(longest, width * 0.2) : 0;
      const room = width - margin * 2 - (column ? column + margin * 1.5 : 0);
      const title = words.fit({ width: room, height: height * 0.2, maxLines: 2 });
      const lines = items.flatMap((text) => wrap(words, text, column));
      const block = lines.length ? capOf(words) + (lines.length - 1) * lineOf(words) : 0;
      const top = margin + Math.max(title ? title.height + title.depth : 0, block) + short * 0.045;
      return {
        art: { x: 0, y: top, width, height: height - top },
        nodes: [
          ...(title ? placeTitle(title, upright(margin, margin), words.ink) : []),
          ...stack(words, items, width - margin - column, margin + capOf(words), column),
        ],
      };
    }
    const title = words.fit({ width: width - margin * 2, height: height * 0.22, maxLines: 3 });
    const captions = words.credits.length + words.facts.length > 0;
    const under = title ? margin + title.height + title.depth : margin * 0.6;
    const captionLine = under + short * 0.03 + capOf(words);
    const top = captions ? captionLine + captionSize * 1.4 : under + short * 0.03;
    return {
      art: { x: 0, y: top, width, height: height - top },
      nodes: [
        ...(title ? placeTitle(title, upright(margin, margin), words.ink) : []),
        ...(captions ? row(words, margin, captionLine, width - margin * 2) : []),
      ],
    };
  },

  spine: (words) => {
    const { width, height, margin, wide } = words;
    const rail = width * (wide ? 0.14 : 0.2);
    const items = [...words.credits, ...words.facts.map(cell)].slice(0, 5);
    const longest = items.reduce((most, text) => Math.max(most, words.captionWidth(text)), 0);
    // Captions sit at the foot of the rail and read the same way as the title.
    const block = Math.min(longest, height * 0.3);
    const inset = margin * 0.8;
    const from = height - inset - (items.length ? block + margin : 0);
    const title = words.fit({ width: from - inset, height: rail - inset * 1.7, maxLines: 2 });
    const step = lineOf(words);
    return {
      art: { x: rail, y: 0, width: width - rail, height },
      nodes: [
        ...items.flatMap((text, i) =>
          words.caption(text, readingUp(inset + capOf(words) + i * step, height - inset), block),
        ),
        ...(title ? placeTitle(title, readingUp(inset, from), words.ink) : []),
      ],
    };
  },

  sleeve: (words) => {
    const { width, height, margin, wide, short } = words;
    const items = [...words.credits, ...words.facts.map(cell)];
    const side = wide ? height - margin * 2 : short * (height > width * 1.1 ? 0.78 : 0.66);
    const x = width - margin - side;
    const y = wide
      ? margin
      : Math.max(margin, (height - side) * (height > width * 1.1 ? 0.3 : 0.26));
    const room = wide ? x - margin * 2 : width - margin * 2;
    const title = words.fit({
      width: wide ? room : Math.min(room, width * 0.8),
      height: wide ? height * 0.4 : Math.min(height * 0.18, height - y - side - margin * 1.8),
      maxLines: wide ? 4 : 2,
    });
    const captionRoom = wide ? room : x - margin * 1.5;
    const narrow = !wide && captionRoom < words.captionSize * 12;
    return {
      art: { x, y, width: side, height: side },
      nodes: [
        ...(narrow
          ? row(words, margin, margin + capOf(words), width - margin * 2)
          : stack(words, items, margin, (wide ? margin : y) + capOf(words), captionRoom)),
        ...(title
          ? placeTitle(title, upright(margin, height - margin - title.height), words.ink)
          : []),
      ],
    };
  },

  label: (words) => {
    const { width, height, margin, wide, short } = words;
    const pad = short * 0.032;
    const most = width * (wide ? 0.34 : 0.56);
    const title = words.fit({
      width: most - pad * 2,
      height: height * (wide ? 0.2 : 0.11),
      maxLines: 3,
    });
    const items = [...words.credits, ...words.facts.map(cell)]
      .slice(0, 5)
      .flatMap((text) => wrap(words, text, most - pad * 2));
    const nodes: SheetNode[] = [];
    if (title || items.length) {
      const list = items.length * lineOf(words);
      const heading = title ? title.height + title.depth : 0;
      const between = title && items.length ? pad * 0.8 : 0;
      const labelHeight =
        pad * 2 + heading + between + (items.length ? list - lineOf(words) + capOf(words) : 0);
      const labelWidth = Math.min(
        most,
        pad * 2 + Math.max(title?.width ?? 0, ...items.map((text) => words.captionWidth(text))),
      );
      const y = height - margin - labelHeight;
      // A rim of bare paper keeps its edge clear of artwork in the same ink.
      for (const [rim, fill] of [
        [short * 0.011, words.paper],
        [0, words.ink],
      ] as const) {
        nodes.push({
          kind: 'rect',
          x: margin - rim,
          y: y - rim,
          width: labelWidth + rim * 2,
          height: labelHeight + rim * 2,
          fill,
        });
      }
      // Printed in reverse, so the label reads as an object and not as a hole in the artwork.
      if (title) nodes.push(...placeTitle(title, upright(margin + pad, y + pad), words.paper));
      const first = y + pad + heading + between + capOf(words);
      items.forEach((text, i) => {
        const matrix = upright(margin + pad, first + i * lineOf(words));
        nodes.push(...words.caption(text, matrix, most - pad * 2, words.paper));
      });
    }
    return { art: { x: 0, y: 0, width, height }, nodes };
  },

  index: (words) => {
    const { width, height, margin, wide, short } = words;
    const table = (x: number, y: number, room: number, up: boolean): SheetNode[] => {
      const step = lineOf(words) * 1.15;
      const lines = [
        ...words.credits.flatMap((text) =>
          wrap(words, text, room).map((part) => [part, ''] as const),
        ),
        ...words.facts.map(({ label, value }) => [label, value] as const),
      ];
      const first = up ? y - (lines.length - 1) * step : y;
      return lines.flatMap(([label, value], i) => {
        const baseline = first + i * step;
        const right = x + room - words.captionWidth(value);
        return [
          ...words.caption(label, upright(x, baseline), value ? room * 0.5 : room),
          ...(value ? words.caption(value, upright(right, baseline)) : []),
        ];
      });
    };
    if (wide) {
      const artWidth = width * 0.64;
      const x = margin * 2 + artWidth;
      const room = width - x - margin;
      const title = words.fit({ width: room, height: height * 0.5, maxLines: 5 });
      return {
        art: { x: margin, y: margin, width: artWidth, height: height - margin * 2 },
        nodes: [
          ...(title ? placeTitle(title, upright(x, margin), words.ink) : []),
          ...table(x, height - margin, room, true),
        ],
      };
    }
    const room = (width - margin * 3) / 3;
    const count =
      words.credits.flatMap((text) => wrap(words, text, room)).length + words.facts.length;
    const title = words.fit({
      width: count ? room * 2 : width - margin * 2,
      height: height * 0.24,
      maxLines: 3,
    });
    // The words take the height they need and the artwork gets the rest.
    const tall = Math.max(
      title ? title.height + title.depth : 0,
      count ? capOf(words) + (count - 1) * lineOf(words) * 1.15 : 0,
    );
    const top = height - margin - tall;
    return {
      art: {
        x: margin,
        y: margin,
        width: width - margin * 2,
        height: top - margin - short * 0.045,
      },
      nodes: [
        ...(title ? placeTitle(title, upright(margin, top), words.ink) : []),
        ...table(margin * 2 + room * 2, top + capOf(words), room, false),
      ],
    };
  },
};

function applyCase(text: string, mode: Settings['titleCase']): string {
  if (mode === 'upper') return text.toLocaleUpperCase('en');
  if (mode === 'lower') return text.toLocaleLowerCase('en');
  return text;
}

/** Least contrast with the paper that an ink may lose itself to by mixing. */
const LEAST_CONTRAST = 1.3;

/**
 * Transparent inks darken light paper and lighten dark paper. White on orange
 * would come out as orange, so an ink that would vanish prints opaque instead.
 */
export function overprint(ink: string, paper: string): Blend {
  const blend = luminance(paper) > 0.18 ? 'multiply' : 'screen';
  const mix = (at: number) => {
    const [a, b] = [ink, paper].map((hex) => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as [
      number,
      number,
    ];
    const value = Math.round((blend === 'multiply' ? a * b : a + b - a * b) * 255);
    return value.toString(16).padStart(2, '0');
  };
  const printed = contrast(`#${mix(1)}${mix(3)}${mix(5)}`, paper);
  return printed < LEAST_CONTRAST && printed < contrast(ink, paper) ? 'normal' : blend;
}

/** WCAG relative luminance of a #rrggbb colour. */
export function luminance(hex: string): number {
  const channel = (at: number) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
