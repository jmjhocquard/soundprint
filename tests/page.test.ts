import { describe, expect, it } from 'vitest';
import { createRandom } from '../src/audio/random.ts';
import {
  boundsOf,
  changePage,
  type Geometry,
  type Hold,
  type Located,
  type PageSize,
  type Pins,
  type Strategy,
} from '../src/doc/page.ts';

const STRATEGIES: readonly Strategy[] = ['scale', 'pin', 'reflow'];
const random = createRandom(20);
const between = (low: number, high: number) => low + random() * (high - low);
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T;

/** Real sheets, awkward ratios, a stamp and a banner. */
const PAGES: readonly PageSize[] = [
  { width: 297, height: 420 },
  { width: 420, height: 297 },
  { width: 304.8, height: 304.8 },
  { width: 609.6, height: 914.4 },
  { width: 1016, height: 571.5 },
  { width: 1000 / 3, height: 700 / 9 },
  { width: 20, height: 27.3 },
  { width: 90, height: 1900 },
];

const geometry = (auto = random() < 0.25): Geometry => ({
  placement: {
    x: between(-80, 700),
    y: between(-80, 700),
    width: between(0.5, 600),
    height: between(0.5, 600),
    turn: pick([0, 0, 90, 180, 270, between(0, 360)]),
    flipX: random() < 0.5,
    flipY: false,
  },
  sizes: { type: between(1, 300), stroke: between(0, 4), lineUnit: between(0.01, 1), margin: 0 },
  across: [between(0, 600), 0],
  down: [between(-20, 900)],
  ...(auto && { auto }),
});
const pins = (): Pins => ({
  ...(random() < 0.3 && { x: pick(['start', 'middle', 'end', 'both'] as const) }),
  ...(random() < 0.3 && { y: pick(['start', 'middle', 'end', 'both'] as const) }),
  elastic: random() < 0.5,
});

describe('changing the page', () => {
  it('ends where one direct change from the last edit would, whatever the way there', () => {
    for (let trial = 0; trial < 3000; trial++) {
      const held = pins();
      const hold: Hold = {
        pins: held,
        surface: random() < 0.5,
        ...(random() < 0.3 && {
          among: { box: { left: 10, top: 20, right: 200, bottom: 90 }, pins: pins() },
        }),
      };
      let page = pick(PAGES);
      let item: Located = { now: geometry() };
      let edited = { page, now: item.now };
      for (let step = 0; step < 14; step++) {
        const to = pick(PAGES);
        const strategy = pick(STRATEGIES);
        if (to === page) {
          expect(changePage(item, page, to, strategy, hold)).toBe(item);
          continue;
        }
        item = changePage(item, page, to, strategy, hold);
        page = to;
        expect(JSON.parse(JSON.stringify(item))).toStrictEqual(item);
        if (to === edited.page) expect(item).toStrictEqual({ now: edited.now });
        else
          expect(item).toStrictEqual(
            changePage({ now: edited.now }, edited.page, to, strategy, hold),
          );
        // What the layout places has no page of its own.
        if (item.now.auto) edited = { page, now: item.now };
        if (random() < 0.2) {
          item = { ...item, now: geometry(false) };
          edited = { page, now: item.now };
        }
      }
    }
  });

  it('notices an edit to any one value', () => {
    const [a, b] = [PAGES[0], PAGES[1]] as [PageSize, PageSize];
    const start = geometry(false);
    const moved = changePage({ now: start }, a, b, 'scale');
    const { placement, sizes } = moved.now;
    if (!placement) throw new Error('No placement.');
    for (const now of [
      { ...moved.now, placement: { ...placement, x: placement.x + 1e-9 } },
      { ...moved.now, placement: { ...placement, flipY: true } },
      { ...moved.now, sizes: { ...sizes, stroke: 9 } },
      { ...moved.now, down: [] },
    ]) {
      const back = changePage({ ...moved, now }, b, a, 'scale');
      expect(back.now).not.toStrictEqual(start);
      expect(changePage(back, a, b, 'pin').now).toStrictEqual(now);
    }
  });

  it('keeps one home, however many pages it has seen', () => {
    let item: Located = { now: geometry(false) };
    let page: PageSize = { width: 100, height: 100 };
    let most = 0;
    for (let i = 1; i < 200; i++) {
      const to = { width: 100 + i, height: 100 + i / 7 };
      item = changePage(item, page, to, pick(STRATEGIES));
      page = to;
      most = Math.max(most, JSON.stringify(item).length);
    }
    expect(most).toBeLessThan(2500);
  });
});

const at = (x: number, y: number, width: number, height: number, turn = 0): Geometry => ({
  placement: { x, y, width, height, turn, flipX: false, flipY: false },
});
const portrait = { width: 200, height: 300 };
const landscape = { width: 300, height: 200 };

describe('the three strategies', () => {
  it('scale keeps relative places and sizes by the short side', () => {
    const big = { width: 600, height: 400 };
    const { now } = changePage({ now: at(50, 30, 40, 20) }, portrait, big, 'scale');
    expect(now).toStrictEqual(at(150, 40, 80, 40));
  });

  it('pin keeps the distance to the nearest edges, or to the middle', () => {
    const go = (from: Geometry, held?: Pins) =>
      changePage({ now: from }, portrait, landscape, 'pin', { pins: held ?? {} }).now;
    expect(go(at(30, 280, 40, 20))).toStrictEqual(at(30, 180, 40, 20));
    expect(go(at(170, 20, 40, 20))).toStrictEqual(at(270, 20, 40, 20));
    expect(go(at(100, 150, 40, 20))).toStrictEqual(at(150, 100, 40, 20));
    expect(go(at(30, 280, 40, 20), { x: 'end' })).toStrictEqual(at(130, 180, 40, 20));
  });

  it('stretches what reaches from edge to edge, also when it lies on its side', () => {
    const go = (from: Geometry) =>
      changePage({ now: from }, portrait, landscape, 'pin', { pins: { elastic: true } }).now;
    expect(go(at(100, 150, 180, 280))).toStrictEqual(at(150, 100, 280, 180));
    expect(go(at(100, 150, 280, 180, 90))).toStrictEqual(at(150, 100, 180, 280, 90));
    // At any other angle it keeps its size.
    expect(go(at(100, 150, 150, 150, 45)).placement).toMatchObject({ width: 150, height: 150 });
  });

  it('never squeezes anything away', () => {
    const stamp = { width: 10, height: 12 };
    const { now } = changePage({ now: at(100, 150, 180, 280) }, portrait, stamp, 'pin', {
      pins: { elastic: true },
    });
    expect(now).toStrictEqual(at(5, 6, 180, 280));
  });

  it('reflow leaves automatic objects to the layout and pins the others', () => {
    const auto = { ...at(100, 150, 50, 50), auto: true };
    expect(changePage({ now: auto }, portrait, landscape, 'reflow')).toStrictEqual({ now: auto });
    // Scale takes it out of the layout, and going back puts it in again.
    const out = changePage({ now: auto }, portrait, landscape, 'scale');
    expect(out.now.auto).toBeUndefined();
    expect(changePage(out, landscape, portrait, 'pin')).toStrictEqual({ now: auto });
    expect(changePage({ now: at(30, 30, 9, 9) }, portrait, landscape, 'reflow').now).toStrictEqual(
      at(30, 30, 9, 9),
    );
  });

  it('measures the box around a turned object', () => {
    const { placement } = at(0, 0, 30, 40, 30);
    const box = boundsOf(placement as NonNullable<typeof placement>);
    expect(box.width).toBeCloseTo(30 * Math.cos(Math.PI / 6) + 20, 9);
    expect(box.height).toBeCloseTo(15 + 40 * Math.cos(Math.PI / 6), 9);
  });
});
