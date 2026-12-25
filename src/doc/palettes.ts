import { PALETTES as FIRST } from '../sheet/options.ts';
import type { Palette } from './types.ts';

/** A palette with a name, to start from. */
export interface NamedPalette extends Palette {
  name: string;
}

export interface PaletteGroup {
  name: string;
  /** What these are after. None copies a work or the colours of a brand. */
  says: string;
  palettes: readonly NamedPalette[];
}

type Row = readonly [id: string, name: string, paper: string, ...inks: string[]];
const group = (name: string, says: string, rows: readonly Row[]): PaletteGroup => ({
  ...{ name, says },
  palettes: rows.map(([id, called, paper, ...inks]) => ({ id, name: called, paper, inks })),
});

/** The main ink of each reads at 4.5:1 or better on its paper, so any of them can carry words. */
export const PALETTE_GROUPS: readonly PaletteGroup[] = [
  {
    name: 'House stock',
    says: 'The papers Soundprint has always had.',
    palettes: FIRST.map(({ id, name, paper, inks }) => ({
      ...{ id, name, paper: paper.toLowerCase() },
      inks: inks.map((ink) => ink.toLowerCase()),
    })),
  },
  group('Swiss', 'Black, white and one loud colour.', [
    ['red-square', 'Red square', '#f2f3f1', '#0e0e0e', '#e2231a', '#8c8f91'],
    ['lake', 'Lake', '#e6eaec', '#10161c', '#0057b8', '#f5c400', '#d8281e'],
    ['timetable', 'Timetable', '#ffd500', '#111111', '#d6001c', '#ffffff'],
    ['red-ground', 'Red ground', '#d2261b', '#ffffff', '#111111', '#f6c9bf'],
  ]),
  group('Bauhaus', 'Primary shapes in primary colours.', [
    ['workshop', 'Workshop', '#edeae0', '#151515', '#d7261e', '#1d4e9e', '#f0b80e'],
    ['weaving-room', 'Weaving room', '#4a1d1f', '#f2ddbf', '#d9642c', '#e3b23c', '#7c9a92'],
    ['blue-disc', 'Blue disc', '#1b4c9c', '#f5f2e8', '#f0c419', '#ff6a57'],
    ['grey-stage', 'Grey stage', '#b9bbb6', '#17181a', '#a3221a', '#f4f3ee', '#2c4c7c'],
  ]),
  group('Japan', 'Dye, seal and lantern.', [
    ['indigo-dye', 'Indigo dye', '#e9edeb', '#1b2a49', '#8fa9bf', '#c0392b'],
    ['vermilion', 'Vermilion', '#ec4a30', '#120c0a', '#f9f1e6', '#7a160d'],
    ['plum-and-moss', 'Plum and moss', '#dadbc8', '#3b1f3a', '#6b7a3a', '#b7657b'],
    ['night-festival', 'Night festival', '#121826', '#f4e9d0', '#f25c3b', '#5fa8a0', '#e8b23a'],
  ]),
  group('Jazz sleeves', 'Two inks, a tinted photograph and a late hour.', [
    ['blue-hour', 'Blue hour', '#16324f', '#f0efe6', '#5fb0d9', '#e9b44c'],
    ['cool-session', 'Cool session', '#7fb4c4', '#10202b', '#f4f1e4', '#a83a12'],
    ['midnight-quartet', 'Midnight quartet', '#0f1115', '#e9e4d4', '#e0503a', '#5b90bb'],
    ['brass', 'Brass', '#cd9420', '#1a120a', '#fff5dc', '#7c1f12'],
  ]),
  group('Risograph', 'Bright drums on uncoated stock. Overprint them.', [
    ['pink-and-blue', 'Pink and blue', '#f5f5f1', '#3255a4', '#ff48b0', '#ffe800'],
    ['teal-and-orange', 'Teal and orange', '#f2f3ee', '#00655e', '#ff6c2f', '#f2c230'],
    ['violet-drum', 'Violet drum', '#f6f5f3', '#5b3a99', '#ff665e', '#00a95c', '#ffe800'],
    ['sunflower-drum', 'Sunflower drum', '#efeeea', '#1c1c1c', '#ffb511', '#f15060', '#0078bf'],
  ]),
  group('Early electronics', 'Panels, screens and wooden sides.', [
    ['patch-bay', 'Patch bay', '#23272b', '#e7e3d8', '#f08a24', '#3fb8a5', '#d9d04a'],
    ['amber-screen', 'Amber screen', '#15100a', '#ffb000', '#a86c08', '#ffe0a0'],
    ['phosphor', 'Phosphor', '#07130d', '#7cffb2', '#2f9b62', '#d6ffe6'],
    ['walnut', 'Walnut', '#d8c7a6', '#2b1a10', '#a4481c', '#3e6b66', '#e9a227'],
  ]),
  group('Editorial', 'Magazine covers of now.', [
    ['lilac-issue', 'Lilac issue', '#d9cff2', '#1d1633', '#ff5a36', '#2e6f5e'],
    ['oxblood-and-sky', 'Oxblood and sky', '#bfd7e8', '#4a0d14', '#c8412e', '#1f4f7a'],
    ['lime-supplement', 'Lime supplement', '#d7e84a', '#1b1f10', '#6a3fb5', '#ffffff'],
    ['salmon-pages', 'Salmon pages', '#f7c9ae', '#23140f', '#0f4c5c', '#b3223a'],
  ]),
  group('Ambient', 'Little contrast between the inks.', [
    ['fog', 'Fog', '#d3d9da', '#2f3e46', '#7c939c', '#b87a93'],
    ['airfield-at-dawn', 'Airfield at dawn', '#f1d3c5', '#3a3550', '#8e86b5', '#e48a6b'],
    ['under-ice', 'Under ice', '#b9dae1', '#12384a', '#3f8ca6', '#7fb7ae', '#f3f8f8'],
    ['slow-green', 'Slow green', '#223a34', '#dde8d9', '#7fa38c', '#c7b77a'],
  ]),
  group('Brutalist', 'Concrete, tape and warning paint.', [
    ['concrete', 'Concrete', '#a9a9a4', '#0c0c0c', '#f2f2ef', '#b52a12'],
    ['board-marks', 'Board marks', '#5f5d57', '#ffffff', '#17150f', '#e0bd55'],
    ['hazard', 'Hazard', '#111111', '#ffdd00', '#ffffff', '#ff4a2b'],
    ['raw-red', 'Raw red', '#0d0d0d', '#ff3b30', '#f1f1f1', '#8c8c8c'],
  ]),
  group('Psychedelic', 'Colours that will not sit still.', [
    ['liquid-light', 'Liquid light', '#3b0f66', '#ffd23f', '#ff5c9f', '#1fd6c1', '#ff8a1f'],
    ['marmalade', 'Marmalade', '#ff8a00', '#3a0a4f', '#c40063', '#fff04d', '#006d77'],
    ['magenta-sky', 'Magenta sky', '#c8006e', '#fff6d0', '#ffc400', '#3d1a8f', '#00c2b2'],
    ['moss-dream', 'Moss dream', '#0e4d3c', '#f7e04b', '#ff6fa3', '#f08a24', '#9be3c4'],
  ]),
  group('Gallery', 'Almost nothing, for a wall.', [
    ['one-black', 'One black', '#fafafa', '#141414', '#77797a', '#bfc1c1'],
    ['a-single-red', 'A single red', '#ffffff', '#2b2b2b', '#d0402b'],
    ['blue-room', 'Blue room', '#f7f8fa', '#12239e', '#8fa0e0'],
    ['bone-on-black', 'Bone on black', '#0b0b0b', '#e9e6dd', '#8c8a84'],
  ]),
];

export const NAMED_PALETTES: readonly NamedPalette[] = PALETTE_GROUPS.flatMap(
  ({ palettes }) => palettes,
);
