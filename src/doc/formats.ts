import type { LengthUnit } from './types.ts';

/** Page sizes, short side first, and how lengths are written. */

/** A CSS pixel in millimetres. */
export const PIXEL = 25.4 / 96;
const INCH = 25.4;

export interface Format {
  id: string;
  name: string;
  /** Short side first, in millimetres. */
  size: readonly [number, number];
  /** What it is measured in where it comes from. */
  unit: LengthUnit;
}

const mm = (id: string, name: string, a: number, b: number): Format => ({
  ...{ id, name, size: [a, b], unit: 'mm' },
});
const cm = (id: string, name: string, a: number, b: number): Format => ({
  ...{ id, name, size: [a * 10, b * 10], unit: 'cm' },
});
const inches = (id: string, name: string, a: number, b: number): Format => ({
  ...{ id, name, size: [a * INCH, b * INCH], unit: 'in' },
});
const px = (id: string, name: string, a: number, b: number): Format => ({
  ...{ id, name, size: [a * PIXEL, b * PIXEL], unit: 'px' },
});

/** `fourfive`, `fiveseven`, `iso`, `twothree`, `square` and `screen` are the sheets of 1.x. */
export const FORMAT_GROUPS: readonly { name: string; formats: readonly Format[] }[] = [
  {
    name: 'Posters',
    formats: [
      inches('fourfive', '16 × 20 in', 16, 20),
      inches('eighteen', '18 × 24 in', 18, 24),
      inches('twothree', '24 × 36 in', 24, 36),
      cm('p3040', '30 × 40 cm', 30, 40),
      cm('p4050', '40 × 50 cm', 40, 50),
      cm('fiveseven', '50 × 70 cm', 50, 70),
      cm('p6080', '60 × 80 cm', 60, 80),
      cm('p70100', '70 × 100 cm', 70, 100),
    ],
  },
  {
    name: 'Records',
    formats: [
      mm('square', '12-inch sleeve', 315, 315),
      mm('sleeve10', '10-inch sleeve', 262, 262),
      mm('sleeve7', '7-inch sleeve', 184, 184),
      mm('cd', 'CD booklet', 120, 120),
      mm('cassette', 'Cassette front', 65, 102),
      px('digital', 'Digital cover, 3000 px', 3000, 3000),
    ],
  },
  {
    name: 'Paper',
    formats: [
      mm('a0', 'A0', 841, 1189),
      mm('a1', 'A1', 594, 841),
      mm('a2', 'A2', 420, 594),
      mm('iso', 'A3', 297, 420),
      mm('a4', 'A4', 210, 297),
      mm('a5', 'A5', 148, 210),
      mm('a6', 'A6', 105, 148),
      mm('b1', 'B1', 707, 1000),
      mm('b2', 'B2', 500, 707),
      mm('b3', 'B3', 353, 500),
      mm('b4', 'B4', 250, 353),
      mm('b5', 'B5', 176, 250),
      inches('letter', 'US Letter', 8.5, 11),
      inches('tabloid', 'US Tabloid', 11, 17),
    ],
  },
  {
    name: 'Screens',
    formats: [
      px('post', 'Square post, 1080 px', 1080, 1080),
      px('portrait', 'Portrait post, 1080 × 1350', 1080, 1350),
      px('story', 'Story, 1080 × 1920', 1080, 1920),
      px('phone', 'Phone, 1290 × 2796', 1290, 2796),
      px('full-hd', 'Full HD, 1920 × 1080', 1080, 1920),
      px('qhd', 'QHD, 2560 × 1440', 1440, 2560),
      px('uhd', '4K, 3840 × 2160', 2160, 3840),
      mm('screen', '9:16', 270, 480),
    ],
  },
];

export const FORMATS: readonly Format[] = FORMAT_GROUPS.flatMap(({ formats }) => formats);
export const formatOf = (id: string): Format | undefined => FORMATS.find((f) => f.id === id);

export const UNITS: Record<LengthUnit, { name: string; size: number; digits: number }> = {
  mm: { name: 'Millimetres', size: 1, digits: 1 },
  cm: { name: 'Centimetres', size: 10, digits: 2 },
  in: { name: 'Inches', size: INCH, digits: 3 },
  px: { name: 'Pixels', size: PIXEL, digits: 0 },
};

/** Lengths in the unit of the page, rounded to what is worth showing. */
export function inUnit(millimetres: number, unit: LengthUnit): number {
  const { size, digits } = UNITS[unit];
  const scale = 10 ** digits;
  return Math.round((millimetres / size) * scale) / scale + 0;
}

export const writeLength = (millimetres: number, unit: LengthUnit): string =>
  `${inUnit(millimetres, unit)} ${unit}`;

/** How far an arrow key moves something: a unit as the page shows it, never less than one can see. */
export const nudgeOf = (unit: LengthUnit): number =>
  unit === 'px' ? PIXEL : unit === 'in' ? 25.4 / 32 : 1;
