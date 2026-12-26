import { describe, expect, it } from 'vitest';
import { ALL_FAMILIES, type FamilyId } from '../src/art/families.ts';
import { newMapping } from '../src/art/mapping.ts';
import type { ArtObject } from '../src/doc/types.ts';
import * as art from '../src/editor/artwork.ts';
import { startOf } from '../src/editor/make.ts';
import { groupsOf, summaryOf } from '../src/studio/settingGroups.ts';

const forms = ALL_FAMILIES.flatMap(({ id, forms }) =>
  forms.map((form) => [id as FamilyId, form.id] as const),
);
const artOf = (family: FamilyId, form: string) =>
  ({ family, form, ...startOf(family, form), mappings: [], seed: 0 }) as unknown as ArtObject;

describe('the groups that settings are shown in', () => {
  it.each(forms)('hold every setting of %s %s once', (family, form) => {
    const groups = groupsOf(family, form);
    const shown = groups.flatMap(({ specs }) => specs.map(({ id }) => id));
    expect([...shown].sort()).toEqual(
      art
        .paramsOf(family, form)
        .map(({ id }) => id)
        .sort(),
    );
    expect(new Set(groups.map(({ name }) => name)).size).toBe(groups.length);
  });

  it('are put back one at a time', () => {
    for (const [family, form] of forms) {
      const start = artOf(family, form);
      const [group, ...others] = groupsOf(family, form);
      if (!group) throw new Error(`No settings for ${family} ${form}.`);
      expect(art.movedIn(start, group.specs)).toEqual([]);
      const far = art
        .paramsOf(family, form)
        .reduce(
          (o, { id, min, max }) => art.setParam(o, id, start.params[id] === max ? min : max),
          start,
        );
      expect(art.movedIn(far, group.specs)).toEqual(group.specs);
      const back = art.resetParams(far, group.specs);
      expect(art.movedIn(back, group.specs)).toEqual([]);
      for (const { specs } of others) expect(art.movedIn(back, specs)).toEqual(specs);
    }
  });

  it('say what they are set to when they are folded away', () => {
    const stack = groupsOf('strata', 'cutouts')[0];
    expect(stack?.name).toBe('Stack');
    const params = { rows: 40, lean: -12, mirror: 1 };
    const set = { params, mappings: [] };
    expect(summaryOf(stack?.specs ?? [], set)).toBe('Layers 40, Lean -12%, Mirror on');
    const way = art.paramsOf('raster', 'halftone').filter(({ id }) => id === 'way');
    // A sheet from before this could be set does not name it.
    expect(summaryOf(way, { params: {}, mappings: [] })).toMatch(/^Time runs \S/);
  });

  it('leave a setting alone that follows the sound', () => {
    const [stack] = groupsOf('strata', 'cutouts');
    const specs = stack?.specs ?? [];
    const plain = art.setParam(art.setParam(artOf('strata', 'cutouts'), 'lean', 41), 'rows', 33);
    const follows = { ...plain, mappings: [newMapping('loudness', 'lean')] };
    expect(summaryOf(specs, follows)).toMatch(/^Layers 33, Lean follows loudness, /);
    expect(art.movedIn(follows, specs).map(({ id }) => id)).toEqual(['rows']);
    const back = art.resetParams(follows, specs);
    expect(back.params.lean).toBe(41);
    expect(art.movedIn(back, specs)).toEqual([]);
    // Switched off, it counts again.
    const off = { ...follows, mappings: [{ ...newMapping('loudness', 'lean'), off: true }] };
    expect(art.movedIn(off, specs).map(({ id }) => id)).toEqual(['rows', 'lean']);
  });
});
