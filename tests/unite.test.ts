import { beforeAll, describe, expect, it } from 'vitest';
import { eachPoint } from '../src/scene/outline.ts';
import { unite } from '../src/scene/unite.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { type Outline, pointsOf } from '../src/text/path.ts';
import { libraryTypefaces } from './support/typefaces.ts';

type Point = [number, number];

/** Rings of points, made without any code of the app but the size of each command. */
function ringsOf(outline: Outline, steps = 60): Point[][] {
  const rings: Point[][] = [];
  for (let i = 0; i < outline.length; ) {
    const command = outline[i++] as number;
    const own: Point[] = [];
    for (let p = pointsOf(command); p > 0; p--) {
      own.push([outline[i++] as number, outline[i++] as number]);
    }
    const ring = rings.at(-1) as Point[];
    if (command === 0) rings.push(own);
    else if (command === 1) ring.push(...own);
    else if (command < 4) {
      const [a, b, c, d] = [ring.at(-1), ...own] as [Point, Point, Point, Point | undefined];
      for (let step = 1; step <= steps; step++) {
        const [t, u] = [step / steps, 1 - step / steps];
        const at = (k: 0 | 1) =>
          d
            ? u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k]
            : u * u * a[k] + 2 * u * t * b[k] + t * t * c[k];
        ring.push([at(0), at(1)]);
      }
    }
  }
  return rings;
}

/** How often the rings go round a point, and how far it is from the nearest edge. */
function around(rings: readonly Point[][], [x, y]: Point): { times: number; near: number } {
  let times = 0;
  let near = Number.POSITIVE_INFINITY;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i] as Point;
      const [bx, by] = ring[(i + 1) % ring.length] as Point;
      const [dx, dy] = [bx - ax, by - ay];
      const long = dx * dx + dy * dy;
      const t = long ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long)) : 0;
      near = Math.min(near, Math.hypot(ax + dx * t - x, ay + dy * t - y));
      if (ay <= y !== by <= y && ax + ((y - ay) / dy) * dx > x) times += by > ay ? 1 : -1;
    }
  }
  return { times, near };
}

/** Compares what two outlines cover, at points away from every edge. Counts what lay over itself. */
function compare(before: Outline, after: Outline, clear: number, across = 40): number {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  eachPoint(before, (x, y) => {
    [left, top] = [Math.min(left, x), Math.min(top, y)];
    [right, bottom] = [Math.max(right, x), Math.max(bottom, y)];
  });
  const [old, now] = [ringsOf(before), ringsOf(after)];
  let twice = 0;
  for (let i = 0; i < across; i++) {
    for (let j = 0; j < across; j++) {
      const at: Point = [
        left + ((right - left) * (i + 0.37)) / across,
        top + ((bottom - top) * (j + 0.61)) / across,
      ];
      const [was, is] = [around(old, at), around(now, at)];
      if (Math.min(was.near, is.near) < clear) continue;
      expect(is.times !== 0, `covered at ${at}`).toBe(was.times !== 0);
      // The rule for inside and outside may not matter any more.
      expect(Math.abs(is.times), `once at ${at}`).toBeLessThan(2);
      if (Math.abs(was.times) > 1) twice++;
    }
  }
  return twice;
}

const box = (x: number, y: number, size: number, back = false): number[] => {
  const points = [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
  ];
  if (back) points.reverse();
  return [...points.flatMap(([a = 0, b = 0], i) => [i ? 1 : 0, a, b]), 4];
};
const K = 0.5522847498;
const circle = (x: number, y: number, r: number): number[] => {
  const k = r * K;
  return [
    ...[0, x, y - r, 3, x + k, y - r, x + r, y - k, x + r, y],
    ...[3, x + r, y + k, x + k, y + r, x, y + r, 3, x - k, y + r, x - r, y + k, x - r, y],
    ...[3, x - r, y - k, x - k, y - r, x, y - r, 4],
  ];
};
const commands = (outline: Outline) => {
  const found: number[] = [];
  for (let i = 0; i < outline.length; ) {
    const command = outline[i++] as number;
    found.push(command);
    i += pointsOf(command) * 2;
  }
  return found;
};
const count = (outline: Outline, command: number) =>
  commands(outline).filter((one) => one === command).length;

describe('uniting outlines', () => {
  it('leaves only the edge of two squares that overlap', () => {
    const both = [...box(0, 0, 20), ...box(10, 10, 20)];
    const one = unite(both, 0.01);
    expect(commands(one)).toEqual([0, 1, 1, 1, 1, 1, 1, 1, 1, 4]);
    expect(compare(both, one, 0.05)).toBeGreaterThan(50);
    const corners = new Set<string>();
    eachPoint(one, (x, y) => corners.add(`${x},${y}`));
    expect([...corners].sort()).toEqual(
      ['0,0', '20,0', '20,10', '30,10', '30,30', '10,30', '10,20', '0,20'].sort(),
    );
  });

  it('hands back what does not overlap as it was, holes and all', () => {
    for (const outline of [
      [],
      box(0, 0, 10),
      [...box(0, 0, 10), ...box(20, 0, 10)],
      [...box(0, 0, 30), ...box(10, 10, 5, true)],
      circle(5, 5, 5),
    ]) {
      expect(unite(outline, 0.01)).toBe(outline);
    }
  });

  it('takes away what lies inside something else', () => {
    const inside = [...box(0, 0, 30), ...box(10, 10, 5)];
    expect(commands(unite(inside, 0.01))).toEqual([0, 1, 1, 1, 1, 4]);
  });

  it('keeps curves as curves, and cuts them where they cross', () => {
    const both = [...circle(0, 0, 100), ...circle(120, 0, 100)];
    const one = unite(both, 0.01);
    expect(count(one, 0)).toBe(1);
    // Four quarters are whole, and four are cut. The rest is one short step to each crossing.
    expect(count(one, 3)).toBe(8);
    expect(count(one, 1)).toBeLessThanOrEqual(4);
    expect(compare(both, one, 0.05)).toBeGreaterThan(50);
    for (const [x, y] of ringsOf(one).flat()) {
      const off = Math.min(...[0, 120].map((at) => Math.abs(Math.hypot(x - at, y) - 100)));
      expect(off).toBeLessThan(0.05);
    }
  });

  it('answers to nonsense without an error', () => {
    for (const odd of [
      [0, 1, 1],
      [0, 1, 1, 4],
      [0, 0, 0, 1, 5, 5, 4],
      [0, 0, 0, 1, 5, 5, 1, 0, 0, 4],
      [...box(0, 0, 10), 0, 50, 50, 4],
    ]) {
      expect(() => unite(odd, 0.01)).not.toThrow();
    }
  });
});

describe('letters', () => {
  /** Variable fonts of several foundries. The first ones are known to be drawn from parts. */
  const FONTS = ['roboto-flex', 'recursive', 'fraunces', 'big-shoulders', 'unbounded'];
  let faces: Typefaces;
  beforeAll(async () => {
    faces = await libraryTypefaces(FONTS.map((font) => ({ font, italic: false, axes: {} })));
  });

  it('cover what they covered before, each place once', () => {
    let overlapping = 0;
    for (const font of FONTS) {
      const [cut] = faces.cuts({ font, italic: false, axes: {} });
      if (!cut) throw new Error(`${font} is not there`);
      for (const letter of 'AKQRXet&') {
        const [glyph] = cut.shape(letter, 0, letter.length, {
          ...{ rtl: false, script: 'Latn', language: 'en', features: {} },
        });
        const before = cut.outline(glyph?.id as number);
        const after = unite(before, cut.upem * 1e-4);
        const twice = compare(before, after, cut.upem * 2e-3, 28);
        if (twice > 0) {
          overlapping++;
          expect(after, `${font} ${letter}`).not.toBe(before);
        }
      }
    }
    // Otherwise this test would prove nothing.
    expect(overlapping).toBeGreaterThan(3);
  });
});
