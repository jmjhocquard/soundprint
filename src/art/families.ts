import { field } from './families/field.ts';
import { orbit } from './families/orbit.ts';
import { phase } from './families/phase.ts';
import { raster } from './families/raster.ts';
import { score } from './families/score.ts';
import { strata } from './families/strata.ts';
import type { Family } from './types.ts';

/** The families of 1.x. Its links and its studio know these and no others. */
export const FAMILIES = [strata, orbit, raster, field, score, phase] as const satisfies Family[];
export const ALL_FAMILIES: readonly Family[] = [...FAMILIES];

export type FamilyId = 'strata' | 'orbit' | 'raster' | 'field' | 'score' | 'phase';

export function familyOf(id: FamilyId): Family {
  const found = ALL_FAMILIES.find((family) => family.id === id);
  if (!found) throw new RangeError(`Unknown family: ${id}`);
  return found;
}
