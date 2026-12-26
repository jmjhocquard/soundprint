import type { FamilyId } from './families.ts';

/**
 * What a form does with the settings that every artwork has. A control that
 * changes nothing is not shown. `tests/reacts.test.ts` draws every form to
 * check these lists.
 */
export interface Reacts {
  /** Quiet sound can be left out. */
  floor: boolean;
  /** Loud and quiet can be pushed apart. */
  contrast: boolean;
  /** Quiet stretches can be lifted to loud ones. */
  even: boolean;
  /** The music chooses the ink of each mark. Otherwise the inks take turns. */
  ink: boolean;
  /** Another seed gives another drawing of the same sound. */
  seed: boolean;
}

type Form = `${FamilyId}/${string}`;

/** These draw times and echoes, or have a loudness scale of their own. */
const NO_FLOOR: ReadonlySet<string> = new Set<Form>([
  ...(['score/arcs', 'score/weave', 'score/notation'] as const),
  ...(['phase/figure', 'phase/sheet', 'phase/column'] as const),
  ...(['liquid/drops', 'liquid/ripple', 'hatch/spheres', 'grain/spray'] as const),
]);
const NO_CONTRAST: ReadonlySet<string> = new Set<string>([...NO_FLOOR, 'blocks/halves']);
/** These show how registers compare, or each attack against the others. */
const NO_EVEN: ReadonlySet<string> = new Set<string>([
  ...NO_FLOOR,
  ...(['ribbon/braid', 'ribbon/river', 'pulse/quarters'] satisfies Form[]),
]);
const OWN_INKS: ReadonlySet<string> = new Set<Form>([
  ...(['raster/contour', 'raster/zebra', 'liquid/ripple'] as const),
]);
const SEEDED: ReadonlySet<string> = new Set<Form>([
  ...(['field/eddies', 'field/rings', 'field/veil', 'mosaic/stones'] as const),
  ...(['liquid/drops', 'liquid/ripple', 'grain/planets', 'grain/spray'] as const),
  ...(['trails/comets', 'trails/plumes', 'growth/roots'] as const),
]);

export function reactsTo(family: FamilyId, form: string): Reacts {
  const id = `${family}/${form}`;
  return {
    floor: !NO_FLOOR.has(id),
    contrast: !NO_CONTRAST.has(id),
    even: !NO_EVEN.has(id),
    ink: !OWN_INKS.has(id),
    seed: SEEDED.has(id),
  };
}
