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

/** Line units are 3, so these are slivers, specks and sheets far larger than anyone prints. */
const FRAMES: readonly [number, number][] = [
  ...([
    [0, 0],
    [3000, 1],
    [12, 12],
    [12, 3000],
    [3000, 12],
    [12, 75_000],
    [75_000, 12],
    [75_000, 3750],
    [3750, 75_000],
    [75_000, 75_000],
  ] as [number, number][]),
];

describe('every frame a handle can be dragged to is drawn, and soon', () => {
  for (const family of ALL_FAMILIES) {
    it(family.id, { timeout: 60_000 }, () => {
      for (const { id: form, start } of family.forms) {
        const params = Object.fromEntries(
          family.params.map(({ id, min, max, step }) => [
            id,
            start?.params[id] ?? min + Math.round((max - min) / 2 / step) * step,
          ]),
        );
        for (const [width, height] of FRAMES) {
          const began = performance.now();
          const layers = generate(map, {
            ...{ family: family.id as FamilyId, form, params },
            reading: start?.reading ?? { floor: 0.05, contrast: 1 },
            ...{ inks: threeInks('pitch'), seed: 1, range: { from: 0, to: 1 }, unit: 3 },
            box: { x: 0, y: 0, width, height },
          });
          // Usually far below a second. The limit only has to tell slow from endless.
          expect(performance.now() - began, `${form} ${width} ${height}`).toBeLessThan(10_000);
          if (Math.min(width, height) < 12) expect(layers).toEqual([]);
        }
      }
    });
  }
});
