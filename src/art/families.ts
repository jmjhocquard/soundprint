import { blocks } from './families/blocks.ts';
import { chord } from './families/chord.ts';
import { coil } from './families/coil.ts';
import { diagram } from './families/diagram.ts';
import { field } from './families/field.ts';
import { grain } from './families/grain.ts';
import { growth } from './families/growth.ts';
import { hatch } from './families/hatch.ts';
import { liquid } from './families/liquid.ts';
import { loom } from './families/loom.ts';
import { modules } from './families/modules.ts';
import { mosaic } from './families/mosaic.ts';
import { optic } from './families/optic.ts';
import { orbit } from './families/orbit.ts';
import { phase } from './families/phase.ts';
import { polar } from './families/polar.ts';
import { pulse } from './families/pulse.ts';
import { raster } from './families/raster.ts';
import { ribbon } from './families/ribbon.ts';
import { score } from './families/score.ts';
import { script } from './families/script.ts';
import { solids } from './families/solids.ts';
import { strata } from './families/strata.ts';
import { tiles } from './families/tiles.ts';
import { trails } from './families/trails.ts';
import { wave } from './families/wave.ts';
import type { Family } from './types.ts';

/** The families of 1.x. Its links and its studio know these and no others. */
export const FAMILIES = [strata, orbit, raster, field, score, phase] as const satisfies Family[];
export const ALL_FAMILIES: readonly Family[] = [
  ...FAMILIES,
  wave,
  polar,
  coil,
  ribbon,
  pulse,
  blocks,
  chord,
  diagram,
  mosaic,
  modules,
  tiles,
  optic,
  liquid,
  hatch,
  grain,
  loom,
  script,
  trails,
  solids,
  growth,
];

export type FamilyId =
  | 'strata'
  | 'orbit'
  | 'raster'
  | 'field'
  | 'score'
  | 'phase'
  | 'wave'
  | 'polar'
  | 'coil'
  | 'ribbon'
  | 'pulse'
  | 'blocks'
  | 'chord'
  | 'diagram'
  | 'mosaic'
  | 'modules'
  | 'tiles'
  | 'optic'
  | 'liquid'
  | 'hatch'
  | 'grain'
  | 'loom'
  | 'script'
  | 'trails'
  | 'solids'
  | 'growth';

export function familyOf(id: FamilyId): Family {
  const found = ALL_FAMILIES.find((family) => family.id === id);
  if (!found) throw new RangeError(`Unknown family: ${id}`);
  return found;
}
