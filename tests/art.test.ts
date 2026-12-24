import { describe, expect, it } from 'vitest';
import { FAMILIES } from '../src/art/families.ts';
import { type ArtRequest, generate } from '../src/art/generate.ts';
import { type Layer, pointCount, Shapes } from '../src/art/geometry.ts';
import { threeInks } from '../src/art/inks.ts';
import { isolines, relax } from '../src/art/isolines.ts';
import { extract } from '../src/audio/extract.ts';
import { createRandom } from '../src/audio/random.ts';
import type { SoundMap } from '../src/audio/soundmap.ts';
import { sheetSize } from '../src/sheet/options.ts';
import { PRESETS } from '../src/sheet/presets.ts';
import { DEMO_IDS, demoMap, silentMap } from './support/sounds.ts';
import { sine } from './support/wav.ts';

const { width, height } = sheetSize('fourfive', false);
const RATE = 44_100;
const BOX = { x: 100, y: 150, width: width - 200, height: height - 700 };

function request(id: string, patch: Partial<ArtRequest> = {}): ArtRequest {
  const preset = PRESETS.find((item) => item.id === id);
  if (!preset) throw new Error(`No preset ${id}.`);
  const { family, form, params, inks, reading } = preset.look;
  const whole = { from: 0, to: 1 };
  return {
    ...{ family, form, params, inks: threeInks(inks), reading },
    ...{ seed: 0, range: whole, box: BOX, unit: width / 1000 },
    ...patch,
  };
}

/** Everything a renderer relies on. */
function check(layers: readonly Layer[], label: string): void {
  for (const layer of layers) {
    const marks = layer.times.length;
    expect(marks, label).toBeGreaterThan(0);
    // One failed assertion is enough to say what is wrong, and thousands are slow.
    expect(layer.points.every(Number.isFinite), `${label}: points`).toBe(true);
    expect(
      layer.times.every((time) => time >= 0 && time <= 1),
      `${label}: times`,
    ).toBe(true);
    if (layer.kind === 'dots') {
      expect(layer.points).toHaveLength(marks * 2);
      expect(
        layer.radii.every((radius) => radius >= 0 && radius < width),
        `${label}: radii`,
      ).toBe(true);
      continue;
    }
    expect(layer.starts, label).toHaveLength(marks + 1);
    expect(layer.starts.at(-1), label).toBe(layer.points.length / 2);
    if (layer.kind === 'lines') {
      expect(
        layer.widths.every((value) => value > 0 && value < width / 4),
        `${label}: widths`,
      ).toBe(true);
    }
  }
}

const bytesOf = (layers: readonly Layer[]) =>
  Buffer.concat(layers.map(({ points }) => Buffer.from(points.buffer))).toString('base64');

const quiet = extract([sine(3, 44_100, 300, 0.001).map((v, i) => v * Math.sin(i / 9000))], 44_100);
const tiny = extract([Float32Array.of(0, 0.5, -0.5, 0.2, 0)], 44_100);

describe('every preset', () => {
  it.each(PRESETS.map(({ id }) => id))('%s draws any sound, the same way every time', (id) => {
    const seen = new Set<string>();
    for (const demo of DEMO_IDS) {
      const layers = generate(demoMap(demo), request(id));
      check(layers, `${id} ${demo}`);
      expect(layers.length).toBeGreaterThan(0);
      expect(pointCount(layers)).toBeLessThan(150_000);
      const bytes = bytesOf(layers);
      expect(bytesOf(generate(demoMap(demo), request(id))) === bytes).toBe(true);
      seen.add(bytes);
    }
    expect(seen.size).toBe(DEMO_IDS.length);
    for (const [name, map] of Object.entries({ quiet, tiny })) {
      check(generate(map, request(id)), `${id} ${name}`);
    }
    const passage = { from: 0.4, to: 0.41 };
    check(generate(demoMap('ballast'), request(id, { range: passage })), `${id} short passage`);
  });

  it('draws silence without inventing sound', () => {
    const silent = silentMap();
    for (const { id } of PRESETS) check(generate(silent, request(id)), `${id} silence`);
    for (const id of ['screenprint', 'burin', 'testcard', 'echoes', 'knot', 'core']) {
      expect(generate(silent, request(id)), id).toEqual([]);
    }
  });

  it('only uses inks it was told to', () => {
    for (const { id } of PRESETS) {
      const layers = generate(demoMap('glasswork'), request(id, { inks: threeInks('one') }));
      expect(
        layers.every(({ ink }) => ink === 0 || ['jacquard', 'weave', 'partbook'].includes(id)),
        id,
      ).toBe(true);
    }
  });
});

describe('every parameter', () => {
  const cases = FAMILIES.flatMap((family) =>
    family.forms.map((form) => ({ family, form: form.id, name: `${family.id} ${form.id}` })),
  );

  it.each(cases)('$name holds at both ends of every control', ({ family, form }) => {
    const base = PRESETS.find(({ look }) => look.family === family.id && look.form === form);
    if (!base) throw new Error(`No preset shows ${family.id} ${form}.`);
    const map = demoMap('glasswork');
    for (const spec of family.params) {
      if (spec.forms && !spec.forms.includes(form)) continue;
      for (const value of [spec.min, spec.max]) {
        const params = { ...base.look.params, [spec.id]: value };
        const layers = generate(map, request(base.id, { params }));
        check(layers, `${spec.id} ${value}`);
        expect(pointCount(layers), `${spec.id} ${value}`).toBeLessThan(400_000);
      }
    }
    for (const end of ['min', 'max'] as const) {
      const params = Object.fromEntries(family.params.map((spec) => [spec.id, spec[end]]));
      check(generate(map, request(base.id, { params })), `everything at ${end}`);
    }
  });

  it.each(cases)('$name shows a change in every control it offers', ({ family, form }) => {
    const base = PRESETS.find(({ look }) => look.family === family.id && look.form === form);
    if (!base) throw new Error(`No preset shows ${family.id} ${form}.`);
    const fingerprint = (layers: readonly Layer[]) =>
      JSON.stringify(
        layers.map((layer) => [
          Buffer.from(layer.points.buffer).toString('base64'),
          layer.kind === 'lines' ? [...layer.widths] : layer.kind === 'dots' ? [...layer.radii] : 0,
        ]),
      );
    const draw = (params: ArtRequest['params']) =>
      fingerprint(generate(demoMap('ballast'), request(base.id, { params })));
    for (const spec of family.params) {
      if (spec.forms && !spec.forms.includes(form)) continue;
      // Not the two ends: a full turn either way is the same angle.
      const middle = spec.min + Math.floor((spec.max - spec.min) / spec.step / 2) * spec.step;
      const looks = [spec.min, middle, spec.max].map((value) =>
        draw({ ...base.look.params, [spec.id]: value }),
      );
      expect(new Set(looks).size, `${family.id} ${form}: ${spec.id} does nothing`).toBeGreaterThan(
        1,
      );
    }
  });
});

describe('a print follows its sound', () => {
  it.each(PRESETS.map(({ id }) => id))('%s spreads its marks over the passage', (id) => {
    const layers = generate(demoMap('glasswork'), request(id));
    if (layers.every((layer) => layer.kind === 'shapes' && layer.compound)) return;
    const times = layers.flatMap(({ times }) => [...times]);
    expect(Math.min(...[1, ...times.slice(0, 5000)])).toBeLessThan(0.2);
    expect(times.reduce((a, b) => Math.max(a, b), 0)).toBeGreaterThan(0.6);
  });
});

it('fills every row of a contact sheet, at any count and shape', () => {
  const map: SoundMap = demoMap('ballast');
  for (const count of [7, 24, 36, 61]) {
    for (const box of [BOX, { x: 0, y: 0, width: 2800, height: 1000 }]) {
      const params = { ...request('contacts').params, count };
      const layers = generate(map, request('contacts', { params, box }));
      const cells = new Set(layers.flatMap((layer) => [...layer.times]));
      const centres = new Map<number, number>();
      for (const layer of layers) {
        if (layer.kind !== 'lines') throw new Error('Expected lines.');
        layer.starts.slice(0, -1).forEach((start) => {
          const row = Math.round((layer.points[start * 2 + 1] as number) / 10);
          centres.set(row, (centres.get(row) ?? 0) + 1);
        });
      }
      expect(Math.abs(cells.size - count), `${count}`).toBeLessThanOrEqual(Math.ceil(count / 3));
      const divides = Array.from({ length: cells.size }, (_, i) => i + 1).some(
        (rows) => rows > 1 && rows < cells.size && cells.size % rows === 0,
      );
      expect(divides, `${cells.size} figures`).toBe(true);
    }
  }
});

describe('sounds that are mostly gaps', () => {
  /** A clap of 40 ms, twice a second, and nothing in between. */
  const claps = () => {
    const random = createRandom(5);
    const data = new Float32Array(RATE * 12);
    for (let hit = 0; hit < 24; hit++) {
      for (let i = 0; i < RATE * 0.04; i++) {
        data[hit * (RATE / 2) + i] = (random() * 2 - 1) * Math.exp(-i / 400);
      }
    }
    return extract([data], RATE);
  };

  it.each(['knot', 'core'])('%s draws the hits, not the silence beside them', (id) => {
    const lines = generate(claps(), request(id)).reduce((sum, { times }) => sum + times.length, 0);
    expect(lines).toBeGreaterThan(20);
  });
});

describe('growth rings', () => {
  it('take their pitch ink from the pitch of each moment', () => {
    const [low, high] = [sine(4, RATE, 80, 0.5), sine(4, RATE, 9000, 0.5)];
    const sound = Float32Array.from({ length: RATE * 8 }, (_, i) =>
      i < RATE * 4 ? (low[i] as number) : (high[i - RATE * 4] as number),
    );
    const layers = generate(
      extract([sound], RATE),
      request('heartwood', { inks: threeInks('pitch') }),
    );
    const inksIn = (from: number, to: number) =>
      layers
        .filter(({ times }) => times.some((time) => time > from && time < to))
        .map(({ ink }) => ink);
    expect(inksIn(0.1, 0.4)).toEqual([0]);
    expect(inksIn(0.6, 0.9)).toEqual([2]);
  });
});

describe('ribbons', () => {
  it('meet without a corner where one line changes ink', () => {
    const xy = [0, 0, 10, 2, 20, 9, 30, 21, 40, 38];
    const widths = [2, 3, 4, 5, 6];
    const shapes = new Shapes();
    shapes.ribbon(0, xy, widths, 0, 2);
    shapes.ribbon(0.5, xy, widths, 2, 4);
    const { points, starts } = shapes.layer(0);
    const at = (i: number) => [points[i * 2], points[i * 2 + 1]];
    const second = starts[1] as number;
    // Both sides of the first piece's end are the two sides of the second one's start.
    expect(at(2)).toEqual(at(second));
    expect(at(3)).toEqual(at(second + 5));
  });
});

describe('isolines', () => {
  const size = 41;
  const cone = Float64Array.from({ length: size * size }, (_, i) =>
    Math.hypot((i % size) - 20, Math.floor(i / size) - 20),
  );

  it('traces circles around a cone, each at its own height', () => {
    const lines = isolines(cone, size, size, 0, 20, 10);
    const inside = lines.filter(({ closed }) => closed);
    expect(inside.length).toBeGreaterThanOrEqual(9);
    for (const { level, xy } of inside) {
      const radius = level * 2 + 1;
      for (let i = 0; i < xy.length; i += 2) {
        const distance = Math.hypot((xy[i] as number) - 20, (xy[i + 1] as number) - 20);
        expect(Math.abs(distance - radius)).toBeLessThan(0.35);
      }
      expect([xy[0], xy[1]]).toEqual([xy.at(-2), xy.at(-1)]);
    }
  });

  it('never lets two levels cross, saddles included', () => {
    const saddle = Float64Array.from({ length: size * size }, (_, i) => {
      const [x, y] = [(i % size) - 20.3, Math.floor(i / size) - 19.6];
      return x * y;
    });
    const value = (x: number, y: number) => (x - 20.3) * (y - 19.6);
    for (const { level, xy } of isolines(saddle, size, size, -300, 300, 12)) {
      const height = -300 + (level + 0.5) * 50;
      for (let i = 0; i < xy.length; i += 2) {
        expect(Math.abs(value(xy[i] as number, xy[i + 1] as number) - height)).toBeLessThan(1.5);
      }
    }
  });

  it('finds nothing in a flat field', () => {
    expect(isolines(new Float64Array(100), 10, 10, 0, 0, 5)).toEqual([]);
    expect(isolines(new Float64Array(100).fill(3), 10, 10, 0, 1, 5)).toEqual([]);
  });

  it('keeps the ends of an open line when it is smoothed', () => {
    const xy = Float32Array.of(0, 0, 1, 1, 2, 0, 3, 1);
    const smooth = relax({ level: 0, closed: false, xy }, 3);
    expect([...smooth.slice(0, 2), ...smooth.slice(-2)]).toEqual([0, 0, 3, 1]);
  });
});
