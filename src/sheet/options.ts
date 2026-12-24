import type { FamilyId } from '../art/families.ts';
import type { Range, Reading } from '../art/passage.ts';
import type { ClassicInkMode, Params } from '../art/types.ts';

export interface Palette {
  id: string;
  name: string;
  paper: string;
  /** Main ink first. It reads at 4.5:1 or better on its paper. */
  inks: readonly [string, string, string];
}

export const PALETTES = [
  { id: 'proof', name: 'Proof white', paper: '#F4F4F1', inks: ['#111214', '#D93A18', '#2B59C3'] },
  { id: 'newsprint', name: 'Newsprint', paper: '#D5D4CE', inks: ['#17181A', '#2638B8', '#6E6F6B'] },
  { id: 'marigold', name: 'Marigold', paper: '#F2B21B', inks: ['#181B5C', '#8A1C6B', '#0B6B4F'] },
  {
    id: 'orange',
    name: 'Safety orange',
    paper: '#FF6A1F',
    inks: ['#141210', '#FFFFFF', '#1B3A8F'],
  },
  { id: 'press', name: 'Stop press', paper: '#C92A18', inks: ['#FFFFFF', '#140B08', '#FFB59A'] },
  { id: 'cobalt', name: 'Cobalt', paper: '#1F3FBF', inks: ['#FFFFFF', '#FFB3C4', '#6FD3BC'] },
  { id: 'bottle', name: 'Bottle', paper: '#16483A', inks: ['#EEF2E6', '#F29BB0', '#D9B43B'] },
  {
    id: 'blotting',
    name: 'Blotting pink',
    paper: '#F3BFCB',
    inks: ['#2A0E2F', '#C4231A', '#0E6E63'],
  },
  { id: 'mint', name: 'Mint ledger', paper: '#BFE3CF', inks: ['#0F2A22', '#7A2E8E', '#2456B8'] },
  { id: 'kraft', name: 'Kraft', paper: '#B89A74', inks: ['#17120C', '#FFFFFF', '#1F3A93'] },
  { id: 'graphite', name: 'Graphite', paper: '#2B2D2F', inks: ['#EBECE8', '#A4A7AA', '#75797E'] },
  { id: 'signal', name: 'Night signal', paper: '#0B1030', inks: ['#E8ECFF', '#FF6BD6', '#4FE3FF'] },
] as const satisfies readonly Palette[];
export type PaletteId = (typeof PALETTES)[number]['id'];

export interface Colours {
  paper: string;
  inks: readonly [string, string, string];
}

/** Sheets, short side first. Real sizes set the PDF page. */
export const FORMATS = [
  { id: 'square', name: 'Square', note: '12 in sleeve', ratio: 1, millimetres: [315, 315] },
  { id: 'fourfive', name: '4:5', note: '16 × 20 in', ratio: 5 / 4, millimetres: [406.4, 508] },
  { id: 'fiveseven', name: '5:7', note: '50 × 70 cm', ratio: 7 / 5, millimetres: [500, 700] },
  { id: 'iso', name: 'A3', note: '297 × 420 mm', ratio: 420 / 297, millimetres: [297, 420] },
  { id: 'twothree', name: '2:3', note: '24 × 36 in', ratio: 3 / 2, millimetres: [609.6, 914.4] },
  { id: 'screen', name: '9:16', note: 'Screen', ratio: 16 / 9, millimetres: [270, 480] },
] as const;
export type FormatId = (typeof FORMATS)[number]['id'];

/** The longest side of every sheet, in sheet units. */
export const LONGEST = 3000;

export function sheetSize(format: FormatId, landscape: boolean) {
  const { ratio } = one(FORMATS, format);
  const short = LONGEST / ratio;
  return landscape ? { width: LONGEST, height: short } : { width: short, height: LONGEST };
}

export const TEMPLATES = [
  { id: 'plate', name: 'Plate', hint: 'Art inside margins, title at the foot.' },
  { id: 'masthead', name: 'Masthead', hint: 'Title across the top, art running off the sheet.' },
  { id: 'spine', name: 'Spine', hint: 'Title up the left edge.' },
  { id: 'sleeve', name: 'Sleeve', hint: 'A square figure in open space.' },
  { id: 'label', name: 'Label', hint: 'Art over the whole sheet, title on a label.' },
  { id: 'index', name: 'Index', hint: 'Title beside a table of measurements.' },
  { id: 'bare', name: 'Bare', hint: 'Art only, over the whole sheet.' },
] as const;
export type TemplateId = (typeof TEMPLATES)[number]['id'];

export const VOICES = [
  { id: 'grotesk', name: 'Schibsted Grotesk', note: 'Grotesk' },
  { id: 'wide', name: 'Unbounded', note: 'Wide' },
  { id: 'condensed', name: 'Big Shoulders', note: 'Condensed' },
  { id: 'serif', name: 'Gloock', note: 'Serif' },
  { id: 'mono', name: 'Martian Mono', note: 'Mono' },
  { id: 'gothic', name: 'Grenze Gotisch', note: 'Blackletter' },
] as const;
export type VoiceId = (typeof VOICES)[number]['id'];

export const CASES = [
  { id: 'typed', name: 'As typed' },
  { id: 'upper', name: 'Capitals' },
  { id: 'lower', name: 'Lowercase' },
] as const;
export type CaseId = (typeof CASES)[number]['id'];

export const TITLE_MAX = 80;
export const LINE_MAX = 60;

/** What a preset sets. */
export interface Look {
  family: FamilyId;
  form: string;
  params: Params;
  inks: ClassicInkMode;
  reading: Reading;
  palette: PaletteId;
  overprint: boolean;
  template: TemplateId;
  voice: VoiceId;
  titleCase: CaseId;
  /** Share of the largest size that fits, 30 to 100. */
  titleSize: number;
}

/** Everything that decides the artwork, apart from the sound itself. */
export interface Settings extends Look {
  /** The preset this began as. Variations and resets start from it. */
  preset: string;
  /** 0 is the preset itself. Every other number is one repeatable variation of it. */
  seed: number;
  /** Replaces the palette's own colours when set. */
  colours: Colours | null;
  format: FormatId;
  landscape: boolean;
  title: string;
  artist: string;
  note: string;
  /** Prints the measured figures. */
  facts: boolean;
  range: Range;
}

export function coloursOf(settings: Pick<Settings, 'palette' | 'colours'>): Colours {
  return settings.colours ?? one(PALETTES, settings.palette);
}

export function one<T extends { id: string }>(options: readonly T[], id: T['id']): T {
  const found = options.find((option) => option.id === id);
  if (!found) throw new RangeError(`Unknown option: ${id}`);
  return found;
}
