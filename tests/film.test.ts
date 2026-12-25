import { describe, expect, it } from 'vitest';
import {
  FILM_SIZES,
  type FilmChoice,
  passageOf,
  planOf,
  timeOfFrame,
} from '../src/desk/filmFiles.ts';
import { fromClassic } from '../src/doc/classic.ts';
import type { Direction } from '../src/doc/types.ts';
import { setMotion } from '../src/editor/motion.ts';
import { filmSize } from '../src/output/film.ts';
import { PRESETS } from '../src/sheet/presets.ts';
import { openingSettings } from '../src/studio/settings.ts';
import { demoMap } from './support/sounds.ts';

const doc = fromClassic(
  openingSettings({ title: 'Ballast', artist: '', note: '' }, PRESETS[0]?.id ?? ''),
  { id: 'ballast', name: 'Ballast' },
);
const choice: FilmChoice = { kind: 'mp4', shorter: 1080, fps: 30, seconds: null, sound: true };

describe('the size and length of a film', () => {
  it('has even sides in the proportions of the sheet', () => {
    expect(filmSize(1, 1080)).toEqual({ width: 1080, height: 1080 });
    expect(filmSize(16 / 9, 1080)).toEqual({ width: 1920, height: 1080 });
    for (const shorter of FILM_SIZES) {
      for (const ratio of [210 / 297, 24 / 36, 1.618, 3, 1 / 7]) {
        const { width, height } = filmSize(ratio, shorter);
        expect([width % 2, height % 2, Math.min(width, height)]).toEqual([0, 0, shorter]);
        expect(Math.abs(width / height / ratio - 1)).toBeLessThan(0.002);
      }
    }
  });
  it('goes by the passage unless a length was chosen', () => {
    const map = demoMap('ballast');
    const passage = passageOf({ range: { from: 0.25, to: 0.75 } }, { name: '', map });
    expect(passage).toBeCloseTo(map.duration / 2, 9);
    expect(planOf(doc, choice, passage).frames).toBe(Math.round(passage * 30));
    expect(planOf(doc, { ...choice, seconds: 6, fps: 24 }, passage).frames).toBe(144);
    expect(passageOf(doc, null)).toBe(0);
    expect(planOf(doc, choice, 0).frames).toBe(1);
  });
});

describe('the moment of each frame', () => {
  const all = (how: 'build' | 'pass', direction: Direction, frames = 5) => {
    const moving = setMotion(doc, { how, direction });
    return Array.from({ length: frames }, (_, i) => timeOfFrame(moving, i, frames));
  };
  it('arrives at the whole drawing when it builds up', () => {
    expect(all('build', 'forward')).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(all('build', 'forward', 1)).toEqual([1]);
  });
  it('leaves room for its own start where it can go round', () => {
    expect(all('pass', 'forward')).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
    expect(all('build', 'both')).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
  });
});
