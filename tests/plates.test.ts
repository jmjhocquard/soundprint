import { expect, test } from 'vitest';
import { contrast, fromOklch, toOklch } from '../src/doc/colour.ts';
import { NAMED_PALETTES } from '../src/doc/palettes.ts';
import type { Palette } from '../src/doc/types.ts';
import { clearOf, GROUND, MARKS, platesOf, SHELL, WORDS } from '../src/studio/plates.ts';

const holds = (palette: Palette) => {
  const plates = platesOf(palette);
  const name = `${palette.id} on ${plates.paper}`;
  expect(contrast(plates.words, plates.paper), `${name}: words`).toBeGreaterThanOrEqual(WORDS);
  for (const ink of plates.registers) {
    expect(contrast(ink, plates.paper), `${name}: ${ink}`).toBeGreaterThanOrEqual(MARKS);
  }
  for (const ground of [SHELL.panel, SHELL.well]) {
    expect(contrast(plates.accent, ground), `${name}: accent`).toBeGreaterThanOrEqual(MARKS);
  }
  const { accent, onAccent, ground, onGround } = plates;
  expect(contrast(onAccent, accent), `${name}: words on ${accent}`).toBeGreaterThanOrEqual(WORDS);
  expect(contrast(ground, plates.paper), `${name}: ${ground}`).toBeGreaterThanOrEqual(GROUND);
  expect(contrast(onGround, ground), `${name}: words on ${ground}`).toBeGreaterThanOrEqual(WORDS);
};

test('every palette can print the sound strip and lend the panels a colour', () => {
  expect(NAMED_PALETTES.length).toBeGreaterThan(50);
  for (const palette of NAMED_PALETTES) holds(palette);
});

test('palettes that nobody would choose hold too', () => {
  const papers = ['#ffffff', '#000000', '#777777', '#767676', '#808080', '#ff0000', '#ffff00'];
  const inks = [['#ffffff'], ['#000000'], ['#7f7f7f'], ['#ffff00', '#fffffe'], ['#0000ff']];
  for (const paper of papers) {
    for (const some of [...inks, [paper], [paper, paper, '#123456']]) {
      holds({ id: some.join('-'), paper, inks: some });
    }
  }
});

test('every paper stands out from the ground, which stays close to a grey', () => {
  for (let light = 0; light <= 1.0001; light += 0.02) {
    for (const [chroma, hue] of [0, 60, 140, 260].flatMap((hue) =>
      [0, 0.08, 0.2].map((c) => [c, hue]),
    )) {
      const { hex: paper } = fromOklch([light, chroma as number, hue as number]);
      holds({ id: 'sweep', paper, inks: ['#161616'] });
      expect(toOklch(platesOf({ id: 'a', paper, inks: ['#161616'] }).ground)[1]).toBeLessThan(
        0.025,
      );
    }
  }
});

test('an ink that is seen stays as it is, and one that is not keeps its hue', () => {
  expect(clearOf('#e2231a', '#ffffff', 3)).toBe('#e2231a');
  const darker = clearOf('#ffe800', '#f5f5f1', 3);
  expect(Math.abs(toOklch(darker)[2] - toOklch('#ffe800')[2])).toBeLessThan(6);
  expect(toOklch(darker)[0]).toBeLessThan(toOklch('#ffe800')[0]);
});

test('three inks give three rows, and one ink gives all of them', () => {
  const three = platesOf({ id: 'a', paper: '#ffffff', inks: ['#111111', '#c0241a', '#1d4e9e'] });
  expect(three.registers).toEqual(['#111111', '#c0241a', '#1d4e9e']);
  expect(three.accent).toBe('#c0241a');
  const one = platesOf({ id: 'b', paper: '#ffffff', inks: ['#111111'] });
  expect(new Set(one.registers)).toEqual(new Set(['#111111']));
  expect(one.accent).toBe(SHELL.ink);
});
