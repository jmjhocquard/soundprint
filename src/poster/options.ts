export interface Palette {
  id: string;
  name: string;
  paper: string;
  ink: string;
  /** Printed only on top of ink. It is too close to some papers to stand alone. */
  accent: string;
  /** Rules and baselines only, never text or data. */
  secondary: string;
}

export const PALETTES = [
  {
    id: 'acid',
    name: 'Acid',
    paper: '#E3F01C',
    ink: '#242521',
    accent: '#F4F3EC',
    secondary: '#929A12',
  },
  {
    id: 'night',
    name: 'Night',
    paper: '#2B2C29',
    ink: '#E3F01C',
    accent: '#5A5F00',
    secondary: '#777D1E',
  },
  {
    id: 'tar',
    name: 'Tar',
    paper: '#2B2C29',
    ink: '#F0EFE7',
    accent: '#C8321A',
    secondary: '#74766E',
  },
  {
    id: 'board',
    name: 'Grey board',
    paper: '#DFE1DE',
    ink: '#242521',
    accent: '#E3F01C',
    secondary: '#969992',
  },
  {
    id: 'cobalt',
    name: 'Cobalt',
    paper: '#DDE5EC',
    ink: '#1A3CB0',
    accent: '#FFC2CF',
    secondary: '#8FA2D2',
  },
  {
    id: 'pink',
    name: 'Pink stock',
    paper: '#F3B6C4',
    ink: '#1D3B30',
    accent: '#F4F3EC',
    secondary: '#B0737F',
  },
] as const satisfies readonly Palette[];
export type PaletteId = (typeof PALETTES)[number]['id'];

/** Poster units. The longest side is always 3000, the largest PNG size. */
export const SHAPES = [
  { id: 'square', name: '1:1', width: 3000, height: 3000 },
  { id: 'portrait', name: '4:5', width: 2400, height: 3000 },
  { id: 'tall', name: '2:3', width: 2000, height: 3000 },
  { id: 'wide', name: '16:9', width: 3000, height: 1687.5 },
] as const;
export type ShapeId = (typeof SHAPES)[number]['id'];

export const LAYOUTS = [
  { id: 'line', name: 'Line' },
  { id: 'disc', name: 'Disc' },
  { id: 'bars', name: 'Bars' },
] as const;
export type LayoutId = (typeof LAYOUTS)[number]['id'];

/** Detail is a stop from 0 to 4. Each layout maps it to its own slice count. */
export const DETAIL_MAX = 4;
const LINE_SLICES = [48, 96, 192, 384, 768] as const;
const DISC_SLICES = [72, 144, 288, 576, 1152] as const;
const BARS_PER_ROW = [16, 24, 48, 64, 96] as const;
export const BAR_ROWS: Record<ShapeId, number> = { square: 3, portrait: 4, tall: 5, wide: 2 };

export const TITLE_MAX = 60;

export interface PosterSettings {
  title: string;
  layout: LayoutId;
  palette: PaletteId;
  shape: ShapeId;
  detail: number;
}

export function sliceCount({ layout, shape, detail }: PosterSettings): number {
  const stop = Math.min(DETAIL_MAX, Math.max(0, Math.round(detail)));
  if (layout === 'line') return LINE_SLICES[stop] ?? LINE_SLICES[2];
  if (layout === 'disc') return DISC_SLICES[stop] ?? DISC_SLICES[2];
  return BAR_ROWS[shape] * (BARS_PER_ROW[stop] ?? BARS_PER_ROW[2]);
}
