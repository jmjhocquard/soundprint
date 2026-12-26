import { describe, expect, it } from 'vitest';
import { ALL_FAMILIES, type FamilyId } from '../src/art/families.ts';
import { type ArtRequest, generate } from '../src/art/generate.ts';
import type { InkMode } from '../src/art/inks.ts';
import { type Reacts, reactsTo } from '../src/art/reacts.ts';
import { startOf } from '../src/editor/make.ts';
import { DEMO_IDS, demoMap } from './support/sounds.ts';

const FORMS = ALL_FAMILIES.flatMap(({ id, forms }) =>
  forms.map((form) => [id as FamilyId, form.id] as const),
);
const text = (value: unknown) =>
  JSON.stringify(value, (_, part) => (ArrayBuffer.isView(part) ? Object.values(part) : part));
const inks = (by: InkMode) => ({ by, steps: 3, ramp: false });

describe('the settings a form reacts to', () => {
  it.each(FORMS)('are those that the studio shows: %s/%s', (family, form) => {
    const { params, reading } = startOf(family, form);
    const draw = (demo: (typeof DEMO_IDS)[number], other: Partial<ArtRequest>) =>
      text(
        generate(demoMap(demo), {
          ...{ family, form, params, reading, inks: inks('pitch'), seed: 0, unit: 1 },
          ...{ range: { from: 0, to: 1 }, box: { x: 0, y: 0, width: 500, height: 640 } },
          ...other,
        }),
      );
    const tries: Record<keyof Reacts, readonly Partial<ArtRequest>[]> = {
      floor: [{ reading: { ...reading, floor: 0.5 } }],
      contrast: [{ reading: { ...reading, contrast: 3 } }],
      even: [{ reading: { ...reading, even: 1 } }],
      ink: [{ inks: inks('level') }, { inks: inks('section') }],
      seed: [{ seed: 5 }],
    };
    const found: Reacts = { floor: false, contrast: false, even: false, ink: false, seed: false };
    for (const demo of DEMO_IDS) {
      const plain = draw(demo, {});
      for (const key of Object.keys(tries) as (keyof Reacts)[]) {
        found[key] ||= tries[key].some((other) => draw(demo, other) !== plain);
      }
      // One sound that shows it is enough. What nothing shows has to be tried on them all.
      if (text(found) === text(reactsTo(family, form))) break;
    }
    expect(found).toEqual(reactsTo(family, form));
  });
});
