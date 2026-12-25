import { describe, expect, it } from 'vitest';
import { generate } from '../src/art/generate.ts';
import type { Layer } from '../src/art/geometry.ts';
import { PRESETS } from '../src/editor/presets.ts';
import { byWidth, type Pen, traceMark } from '../src/output/pen.ts';
import { evaluate } from '../src/scene/evaluate.ts';
import { openingDoc } from '../src/studio/start.ts';
import { demoMap } from './support/sounds.ts';

describe('the pen', () => {
  const log = (layer: Layer, mark = 0) => {
    const moves: string[] = [];
    const pen: Pen = {
      move: (x, y) => moves.push(`M${x},${y}`),
      line: (x, y) => moves.push(`L${x},${y}`),
      curve: (a, b, x, y) => moves.push(`Q${a},${b},${x},${y}`),
      circle: (x, y, r) => moves.push(`O${x},${y},${r}`),
      close: () => moves.push('Z'),
    };
    traceMark(layer, mark, pen);
    return moves.join(' ');
  };
  const lines = (smooth: boolean, closed: boolean): Layer => ({
    ...{ kind: 'lines', ink: 0, smooth, closed },
    points: Float32Array.of(9, 9, 9, 9, 0, 0, 4, 0, 4, 4, 0, 4),
    starts: Uint32Array.of(0, 2, 6),
    widths: Float32Array.of(1, 2),
    times: Float32Array.of(0, 1),
  });

  it('draws only the mark it was asked for, with corners or curves', () => {
    expect(log(lines(false, false), 1)).toBe('M0,0 L4,0 L4,4 L0,4');
    expect(log(lines(false, true), 1)).toBe('M0,0 L4,0 L4,4 L0,4 Z');
    expect(log(lines(true, false), 1)).toBe('M0,0 Q4,0,4,2 Q4,4,0,4');
    expect(log(lines(true, true), 1)).toBe('M0,2 Q0,0,2,0 Q4,0,4,2 Q4,4,2,4 Q0,4,0,2 Z');
  });

  it('gathers line weights without losing a mark', () => {
    const map = demoMap('glasswork');
    const faces = { cuts: () => [] };
    let seen = 0;
    for (const { name, apply } of PRESETS.slice(-23)) {
      const shown = evaluate(apply(openingDoc()), {
        ...{ faces, sound: () => map, art: () => undefined },
      });
      for (const layer of shown.missing.flatMap(({ request }) => generate(map, request))) {
        if (layer.kind !== 'lines') continue;
        seen++;
        const groups = [...byWidth(layer).entries()];
        expect(groups.flatMap(([, marks]) => marks).length, name).toBe(layer.times.length);
        for (const [width, marks] of groups) {
          const off = marks.map((mark) => Math.abs(width - (layer.widths[mark] as number)));
          expect(Math.max(...off), name).toBeLessThanOrEqual(0.25);
        }
      }
    }
    expect(seen).toBeGreaterThan(5);
  });
});
