import type { SoundMap } from '../audio/soundmap.ts';
import type { FamilyId } from './families.ts';
import { familyOf } from './families.ts';
import type { Box, Layer } from './geometry.ts';
import { Passage, type Range, type Reading } from './passage.ts';
import type { InkMode, Params } from './types.ts';

/** What the artwork depends on. Words and colours are not here, so changing them costs nothing. */
export interface ArtRequest {
  family: FamilyId;
  form: string;
  params: Params;
  inks: InkMode;
  reading: Reading;
  seed: number;
  range: Range;
  box: Box;
  /** One thousandth of the shorter side of the sheet. */
  unit: number;
  offset?: { x: number; y: number } | undefined;
}

/** The same sound and request always give the same marks. */
export function generate(map: SoundMap, request: ArtRequest): Layer[] {
  const { family, range, seed, ...input } = request;
  return familyOf(family).draw({
    ...input,
    passage: new Passage(map, range),
    seed: (Math.imul(seed + 1, 0x9e3779b1) ^ map.seed) >>> 0,
  });
}
