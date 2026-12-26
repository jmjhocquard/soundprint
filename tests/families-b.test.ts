import { describe, expect, it } from 'vitest';
import { apart, cutsOf } from '../src/art/cuts.ts';
import { ALL_FAMILIES, type FamilyId } from '../src/art/families.ts';
import { type ArtRequest, generate } from '../src/art/generate.ts';
import { type Box, type Layer, pointCount } from '../src/art/geometry.ts';
import { threeInks } from '../src/art/inks.ts';
import { frameOf, toPage } from '../src/art/local.ts';
import { newMapping } from '../src/art/mapping.ts';
import { Passage } from '../src/art/passage.ts';
import { type Family, type FormSpec, INK_MODES, isLive } from '../src/art/types.ts';
import { extract } from '../src/audio/extract.ts';
import { DEMO_IDS, demoMap, silentMap } from './support/sounds.ts';

const IDS = [
  'mosaic',
  'modules',
  'tiles',
  'optic',
  'liquid',
  'hatch',
  'grain',
  'loom',
  'script',
  'trails',
  'solids',
  'growth',
];

const UNIT = 3;
const TALL: Box = { x: 0, y: 0, width: 3000, height: 4000 };
const BOXES: Record<string, Box> = {
  tall: TALL,
  wide: { x: 240, y: 90, width: 4000, height: 2600 },
  narrow: { x: 100, y: 50, width: 600, height: 3000 },
};
const whole = { from: 0, to: 1 };

/** Parameters that are meant to carry marks over the edge of the box, by form. */
const LEAVES: Record<string, readonly string[]> = {};

const FORMS = IDS.flatMap((id) => {
  const family = ALL_FAMILIES.find((one) => one.id === id);
  if (!family) throw new Error(`No family ${id}.`);
  return family.forms.map((form) => ({ family, form, name: `${id} ${form.id}` }));
});

function request(family: Family, form: FormSpec, patch: Partial<ArtRequest> = {}): ArtRequest {
  if (!form.start) throw new Error(`${family.id} ${form.id} has no start settings.`);
  const { params, reading } = form.start;
  return {
    ...{ family: family.id as FamilyId, form: form.id, params, reading, inks: threeInks('one') },
    ...{ seed: 0, range: whole, box: TALL, unit: UNIT, ...patch },
  };
}

const specsOf = (family: Family, form: FormSpec) =>
  family.params.filter(({ forms }) => !forms || forms.includes(form.id));

/** Everything a renderer relies on, with one assertion per layer because thousands are slow. */
function check(layers: readonly Layer[], label: string, box?: Box): void {
  for (const layer of layers) {
    const { points, times } = layer;
    const marks = times.length;
    expect(marks, label).toBeGreaterThan(0);
    expect(points.every(Number.isFinite), `${label}: points`).toBe(true);
    expect(
      times.every((time) => time >= 0 && time <= 1),
      `${label}: times`,
    ).toBe(true);
    if (layer.kind === 'dots') {
      expect(points, label).toHaveLength(marks * 2);
      expect(
        layer.radii.every((radius) => radius > 0),
        `${label}: radii`,
      ).toBe(true);
    } else {
      expect(layer.starts, label).toHaveLength(marks + 1);
      expect(layer.starts.at(-1), label).toBe(points.length / 2);
    }
    if (layer.kind === 'lines') {
      expect(
        layer.widths.every((width) => width > 0),
        `${label}: widths`,
      ).toBe(true);
    }
    if (box) expect(outside(layer, box), `${label}: outside the box`).toBeLessThan(0.5);
  }
}

/** How far the furthest edge of a layer is outside a box. Round ends of thin lines do not count. */
function outside(layer: Layer, box: Box): number {
  let most = 0;
  const look = (x: number, y: number, r: number) => {
    most = Math.max(most, box.x - x + r, x + r - box.x - box.width);
    most = Math.max(most, box.y - y + r, y + r - box.y - box.height);
  };
  for (let i = 0; i < layer.times.length; i++) {
    const own = layer.kind === 'dots';
    const from = own ? i : (layer.starts[i] as number);
    const to = own ? i + 1 : (layer.starts[i + 1] as number);
    const width = layer.kind === 'lines' ? (layer.widths[i] as number) / 2 : 0;
    const r = own ? (layer.radii[i] as number) : Math.max(0, width - 4 * UNIT);
    for (let p = from; p < to; p++) {
      look(layer.points[p * 2] as number, layer.points[p * 2 + 1] as number, r);
    }
  }
  return most;
}

/** Changes whenever the drawing does. */
function print(layers: readonly Layer[]): string {
  const parts = layers.map((layer) => {
    let sum = 0;
    for (let i = 0; i < layer.points.length; i++)
      sum += (layer.points[i] as number) * (1 + (i % 7));
    const sizes = layer.kind === 'dots' ? layer.radii : layer.kind === 'lines' ? layer.widths : [];
    let size = 0;
    for (const value of sizes) size += value;
    return [layer.kind, layer.ink, layer.alpha ?? 1, layer.times.length, sum, size];
  });
  return JSON.stringify(parts);
}

function furthest(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  map: (n: number, i: number) => number,
) {
  let most = a.length === b.length ? 0 : Infinity;
  for (let i = 0; i < a.length; i++) {
    most = Math.max(most, Math.abs((a[i] as number) - map(b[i] as number, i)));
  }
  return most;
}

const oneClick = () => {
  const samples = new Float32Array(44_100 * 2);
  for (let i = 0; i < 2000; i++) samples[30_000 + i] = Math.sin(i / 7) * Math.exp(-i / 400);
  return extract([samples], 44_100);
};

describe.each(FORMS)('$name', ({ family, form }) => {
  it('draws every sound its own way, the same each time', () => {
    const seen = new Set<string>();
    for (const demo of DEMO_IDS) {
      for (const [name, box] of Object.entries(BOXES)) {
        const layers = generate(demoMap(demo), request(family, form, { box }));
        check(layers, `${demo} ${name}`, box);
        expect(layers.length, `${demo} ${name}`).toBeGreaterThan(0);
        expect(pointCount(layers), `${demo} ${name}`).toBeLessThanOrEqual(60_000);
      }
      const once = print(generate(demoMap(demo), request(family, form)));
      expect(print(generate(demoMap(demo), request(family, form)))).toBe(once);
      seen.add(once);
    }
    expect(seen.size).toBe(DEMO_IDS.length);
  });

  it('holds with silence, one click, a moment and every kind of ink', () => {
    check(generate(silentMap(), request(family, form)), 'silence', TALL);
    check(generate(oneClick(), request(family, form)), 'one click', TALL);
    const range = { from: 0.4, to: 0.43 };
    for (const demo of DEMO_IDS) {
      check(generate(demoMap(demo), request(family, form, { range })), `${demo} short`, TALL);
    }
    for (const by of ['pitch', 'level', 'section', 'time'] as const) {
      for (const inks of [threeInks(by), { by, steps: 12, ramp: true }]) {
        const layers = generate(demoMap('ballast'), request(family, form, { inks }));
        check(layers, `${by} ${inks.steps}`, TALL);
        expect(layers.every(({ ink }) => ink >= 0 && ink < inks.steps)).toBe(true);
        const used = new Set(layers.map(({ ink }) => ink)).size;
        expect(used, `inks by ${by}`).toBeGreaterThan(1);
      }
    }
  });

  it('changes with every parameter and holds at both ends', () => {
    const { params } = request(family, form);
    const specs = specsOf(family, form);
    expect(Object.keys(params).sort()).toEqual(specs.map(({ id }) => id).sort());
    for (const { id, min, max } of specs) {
      const value = params[id] as number;
      expect(value >= min && value <= max, `${id} starts in its range`).toBe(true);
      for (const [name, box] of Object.entries(BOXES)) {
        const stays = !LEAVES[`${family.id} ${form.id}`]?.includes(id);
        const ends = [min, max].map((end) => {
          const label = `${name} ${id} ${end}`;
          const patch = { box, params: { ...params, [id]: end } };
          const layers = generate(demoMap('glasswork'), request(family, form, patch));
          check(layers, label, stays ? box : undefined);
          expect(pointCount(layers), label).toBeLessThan(240_000);
          return print(layers);
        });
        expect(ends[0] === ends[1], `${name}: ${id} changes nothing`).toBe(false);
      }
    }
  }, 60_000);

  it('stays light enough with many inks and with several sliders at their ends', () => {
    const inks = { by: 'pitch', steps: 12, ramp: true } as const;
    for (const demo of DEMO_IDS) {
      const count = pointCount(generate(demoMap(demo), request(family, form, { inks })));
      expect(count, demo).toBeLessThanOrEqual(60_000);
    }
    let { params } = request(family, form);
    let most = 0;
    for (const { id, min, max } of specsOf(family, form)) {
      for (const end of [min, max]) {
        const tried = { ...params, [id]: end };
        const layers = generate(
          demoMap('ballast'),
          request(family, form, { inks: threeInks('pitch'), params: tried }),
        );
        if (pointCount(layers) <= most) continue;
        most = pointCount(layers);
        params = tried;
      }
    }
    expect(most, JSON.stringify(params)).toBeLessThan(240_000);
  }, 60_000);

  it('follows the sound in everything it offers', () => {
    const plain = print(generate(demoMap('ballast'), request(family, form)));
    const offered = [
      ...specsOf(family, form)
        .filter((spec) => isLive(spec, form.id))
        .map(({ id }) => id),
      ...(form.marks ?? []),
    ];
    expect(offered.length).toBeGreaterThan(1);
    for (const target of offered) {
      const mappings = [newMapping('loudness', target)];
      const moved = generate(demoMap('ballast'), request(family, form, { mappings }));
      expect(moved.every(({ points }) => points.every(Number.isFinite), target)).toBe(true);
      expect(print(moved) === plain, `${target} changes nothing`).toBe(false);
    }
  });

  it('is the same picture elsewhere and at another scale', () => {
    for (const [name, box, unit] of [
      ['tall', { x: 100, y: 150, width: 2200, height: 2300 }, 2.4],
      ['wide', { x: 211.2, y: 96.7, width: 3100, height: 1240 }, 2.4],
      ['square', { x: 144, y: 144, width: 2112, height: 2112 }, 2.4],
    ] as [string, Box, number][]) {
      const scale = UNIT / unit;
      for (const { id } of INK_MODES) {
        const inks = threeInks(id);
        const placed = generate(
          demoMap('ballast'),
          request(family, form, { box, unit, inks, seed: 3 }),
        );
        const origin = { x: 0, y: 0, width: box.width * scale, height: box.height * scale };
        const own = generate(
          demoMap('ballast'),
          request(family, form, { box: origin, inks, seed: 3 }),
        );
        expect(own.map(({ kind, ink }) => [kind, ink])).toEqual(
          placed.map(({ kind, ink }) => [kind, ink]),
        );
        placed.forEach((layer, i) => {
          const other = own[i] as Layer;
          const place = (n: number, j: number) => n / scale + (j % 2 ? box.y : box.x);
          expect(furthest(layer.points, other.points, place), `${name} ${id} points`).toBeLessThan(
            0.01,
          );
          expect(
            furthest(layer.times, other.times, (n) => n),
            `${name} ${id} times`,
          ).toBeLessThan(1e-5);
          if (layer.kind !== 'dots' && other.kind !== 'dots') {
            expect(other.starts, `${name} ${id} starts`).toEqual(layer.starts);
          }
          const sizes = (l: Layer) =>
            l.kind === 'dots' ? l.radii : l.kind === 'lines' ? l.widths : [];
          const size = furthest(sizes(layer), sizes(other), (n) => n / scale);
          expect(size, `${name} ${id} sizes`).toBeLessThan(0.002);
        });
      }
    }
  });
});

describe('the edge of the sheet', () => {
  const box = { x: 10, y: 20, width: 300, height: 600 };
  const dot = (x: number, y: number): Layer[] => [
    { kind: 'dots', ink: 0, points: [x, y], radii: [1], times: [0] } as unknown as Layer,
  ];
  const placed = (x: number, y: number) =>
    toPage(dot(x, y), box, 3, frameOf(box, 3)).flatMap(({ points }) => [...points]);

  it('flattens what leans over by a hair', () => {
    expect(placed(-0.6, 200.9)).toEqual([10, 620]);
  });

  it('leaves a real overflow in sight, so that a family cannot hide one', () => {
    expect(placed(-5, 210)).toEqual([-5, 650]);
  });
});

describe('parts of the music', () => {
  const passage = new Passage(demoMap('ballast'), whole);

  it('cuts the whole length into as many parts as asked for, none a sliver', () => {
    for (const count of [1, 2, 5, 12, 40]) {
      const cuts = cutsOf(passage, count);
      expect(cuts).toHaveLength(count + 1);
      expect([cuts[0], cuts[count]]).toEqual([0, 1]);
      const parts = cuts.slice(1).map((cut, i) => cut - (cuts[i] as number));
      expect(Math.min(...parts), `${count} parts`).toBeGreaterThan(0.2 / count);
    }
  });

  it('picks strong moments from all over the piece, each once and the strongest first', () => {
    const moments = apart(passage, 8);
    expect(new Set(moments.map(({ time }) => time)).size).toBe(8);
    const strengths = moments.map(({ strength }) => strength);
    expect(strengths).toEqual([...strengths].sort((a, b) => b - a));
    const times = moments.map(({ time }) => time);
    expect(Math.max(...times) - Math.min(...times)).toBeGreaterThan(0.5);
  });

  it('has nothing to pick from in silence, and still cuts it', () => {
    const silence = new Passage(silentMap(), whole);
    expect(apart(silence, 8)).toEqual([]);
    expect(cutsOf(silence, 4)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });
});

describe('the tunnel', () => {
  const { family, form } = FORMS.find(
    ({ name }) => name === 'optic nest',
  ) as (typeof FORMS)[number];

  /** How far the corners of one frame are outside another, both of four corners. */
  const beyond = (inner: ArrayLike<number>, outer: ArrayLike<number>): number => {
    const [ax, ay, bx, by, cx, cy] = [0, 1, 2, 3, 4, 5].map((i) => outer[i] as number) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const side = (x: number, y: number) => {
      // Along both sides of the outer frame, from its first corner: 0 to 1 is inside.
      const [u, v] = [bx - ax, by - ay];
      const [p, q] = [cx - bx, cy - by];
      const along = ((x - ax) * u + (y - ay) * v) / (u * u + v * v);
      const down = ((x - ax) * p + (y - ay) * q) / (p * p + q * q);
      return Math.max(-along, along - 1, -down, down - 1);
    };
    return Math.max(...[0, 2, 4, 6].map((i) => side(inner[i] as number, inner[i + 1] as number)));
  };

  it.each(DEMO_IDS)('has every frame inside the one before, however it turns: %s', (id) => {
    for (const twist of [-90, 32, 90]) {
      for (const across of [8, 16, 30, 80]) {
        const params = { ...form.start?.params, twist, across, depth: 100 };
        const layers = generate(demoMap(id), request(family, form, { params }));
        const frames = layers.flatMap(({ points }) =>
          Array.from({ length: points.length / 8 }, (_, i) => points.slice(i * 8, i * 8 + 8)),
        );
        expect(frames.length).toBeGreaterThan(8);
        const out = frames.slice(1).map((one, i) => beyond(one, frames[i] as (typeof frames)[0]));
        expect(Math.max(...out), `${twist} ${across}`).toBeLessThan(0.001);
      }
    }
  });
});

describe('cubes', () => {
  const family = ALL_FAMILIES.find(({ id }) => id === 'solids') as Family;
  const form = family.forms[0] as FormSpec;
  const params = { ...form.start?.params, across: 30, height: 16, stripes: 9, clear: 0 };
  const marks = (box: Box) =>
    generate(
      demoMap(DEMO_IDS[0] as (typeof DEMO_IDS)[number]),
      request(family, form, { params, box }),
    ).reduce((sum, { times }) => sum + times.length, 0);

  it('are few enough to be saved on a long thin band', () => {
    expect(marks({ x: 0, y: 0, width: 3000, height: 100 })).toBeLessThan(20_000);
    // On any usual sheet there are as many as were asked for.
    expect(marks(TALL)).toBeGreaterThan(3000);
  });
});
