import { describe, expect, it } from 'vitest';
import { ALL_FAMILIES, FAMILIES, type FamilyId } from '../src/art/families.ts';
import { generate } from '../src/art/generate.ts';
import { threeInks } from '../src/art/inks.ts';
import { DEMO_RATE } from '../src/audio/demos.ts';
import { extract } from '../src/audio/extract.ts';
import { renderStudy } from './support/studies.ts';

/** Two seconds with a few attacks. Most of the sheet hears nothing. */
const map = extract(renderStudy('blip'), DEMO_RATE);

describe('no slider empties the sheet', () => {
  const old = new Set<string>(FAMILIES.map(({ id }) => id));
  for (const family of ALL_FAMILIES.filter(({ id }) => !old.has(id))) {
    it(family.id, () => {
      for (const form of family.forms) {
        const { start } = form;
        if (!start) throw new Error(`${family.id} ${form.id} has no start settings.`);
        for (const param of family.params) {
          if (param.forms && !param.forms.includes(form.id)) continue;
          for (const value of [param.min, param.max]) {
            const layers = generate(map, {
              ...{ family: family.id as FamilyId, form: form.id, reading: start.reading },
              params: { ...start.params, [param.id]: value },
              ...{ inks: threeInks('pitch'), seed: 1, range: { from: 0, to: 1 }, unit: 3 },
              box: { x: 0, y: 0, width: 3000, height: 4000 },
            });
            const marks = layers.reduce((sum, { times }) => sum + times.length, 0);
            expect(marks, `${form.id} ${param.id} ${value}`).toBeGreaterThan(0);
          }
        }
      }
    });
  }
});
