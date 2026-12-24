import type { Range } from '../art/passage.ts';
import { coloursOf, FORMATS, one, type Settings, type VoiceId } from '../sheet/options.ts';
import { FIGURES } from './fields.ts';
import type { Placement } from './page.ts';
import type { Doc, DocObject, Role, TextObject, TextStyle } from './types.ts';

/** What 1.x set its titles in: the family, its weight, tracking and leading. */
const VOICES: Record<VoiceId, readonly [string, Record<string, number>, number, number]> = {
  grotesk: ['schibsted-grotesk', { wght: 900 }, -0.03, 0.88],
  wide: ['unbounded', { wght: 700 }, -0.035, 0.98],
  // The library's cut of this face draws its former weight of 800 at 733.
  condensed: ['big-shoulders', { wght: 733, opsz: 72 }, -0.005, 0.88],
  serif: ['gloock', { wght: 400 }, -0.015, 0.98],
  mono: ['martian-mono', { wght: 300, wdth: 100 }, -0.05, 1.12],
  gothic: ['grenze-gotisch', { wght: 700 }, 0, 0.78],
};

/** 1.x never joined letters. */
const FEATURES = { liga: 0, clig: 0 };

const style = (
  font: string,
  axes: Record<string, number>,
  tracking: number,
  leading: number,
  size: number,
): TextStyle => ({
  font,
  axes,
  tracking,
  leading,
  size,
  italic: false,
  paragraph: 0,
  case: 'typed',
  align: 'start',
  features: FEATURES,
});

/** Turns the settings of a 1.x link into a document with the same picture. */
export function fromClassic(settings: Settings, sound: Doc['sound'] = null): Doc {
  const { millimetres, id: format } = one(FORMATS, settings.format);
  const [narrow, long] = millimetres;
  const [width, height] = settings.landscape ? [long, narrow] : [narrow, long];
  const short = Math.min(width, height);
  const { paper, inks } = coloursOf(settings);
  const base = { opacity: 1, blend: 'normal', auto: true } as const;
  // The layout decides where everything goes. Until then an object fills the sheet.
  const place: Placement = {
    x: width / 2,
    y: height / 2,
    width,
    height,
    turn: 0,
    flipX: false,
    flipY: false,
  };
  const caption = style('fragment-mono', { wght: 400 }, 0.01, 1.45, 0.0165 * short);
  const small = (id: string, role: Role, text: string): TextObject => ({
    ...base,
    kind: 'text',
    id,
    role,
    place,
    text,
    style: caption,
    sizing: { mode: 'natural' },
    fill: 'ink1',
    stroke: 'none',
    strokeWidth: 0,
  });
  const [font, axes, tracking, leading] = VOICES[settings.voice];
  const objects: DocObject[] = [
    {
      ...base,
      kind: 'art',
      id: 'art',
      role: 'art',
      place,
      family: settings.family,
      form: settings.form,
      params: settings.params,
      by: settings.inks,
      colours: { kind: 'inks', colours: ['ink1', 'ink2', 'ink3'] },
      mappings: [],
      reading: settings.reading,
      seed: settings.seed,
      line: short / 1000,
      overprint: settings.overprint,
      offset: 'place',
    },
  ];
  if (settings.template === 'label') {
    const solid = (id: string, role: Role, fill: string): DocObject => ({
      ...base,
      kind: 'shape',
      id,
      role,
      place,
      shape: 'rect',
      fill,
      stroke: 'none',
      strokeWidth: 0,
    });
    objects.push(solid('frame', 'frame', 'paper'), solid('panel', 'panel', 'ink1'));
  }
  objects.push(
    {
      ...small('title', 'title', '{title}'),
      style: {
        ...style(font, axes, tracking, leading, 0.1 * short),
        case: settings.titleCase,
      },
      sizing: { mode: 'fit', lines: 2 },
    },
    small('artist', 'artist', '{artist}'),
    small('note', 'note', '{note}'),
    ...(settings.facts ? FIGURES.map(({ id, text }) => small(id, 'fact', text)) : []),
  );
  const range: Range = settings.range;
  return {
    version: 2,
    name: settings.title.trim(),
    page: { width, height, unit: 'mm', format, margin: 0.055 * short, bleed: 0, safe: 0 },
    palette: { id: settings.colours ? 'custom' : settings.palette, paper, inks: [...inks] },
    ground: 'paper',
    details: { title: settings.title, artist: settings.artist, note: settings.note },
    sound,
    range,
    layout: { id: settings.template, title: settings.titleSize / 100, caption: 0.0165 },
    grid: { columns: 0, rows: 0, gutter: 0, baseline: 0, shown: false },
    guides: { across: [], down: [] },
    objects,
  };
}
