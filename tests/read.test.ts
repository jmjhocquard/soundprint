import { beforeAll, describe, expect, it } from 'vitest';
import { generate } from '../src/art/generate.ts';
import { createRandom } from '../src/audio/random.ts';
import { fromClassic } from '../src/doc/classic.ts';
import { changePage, type Placement } from '../src/doc/page.ts';
import { LIMITS, type ReadResult, readDoc, readDocText } from '../src/doc/read.ts';
import type { ArtObject, Doc, DocObject, Gradient, GroupObject } from '../src/doc/types.ts';
import { evaluate, leavesOf, requestOf } from '../src/scene/evaluate.ts';
import { PRESETS } from '../src/sheet/presets.ts';
import { openingSettings } from '../src/studio/settings.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

const PLACE: Placement = {
  ...{ x: 100, y: 80, width: 60, height: 40 },
  ...{ turn: 12, flipX: false, flipY: true },
};
const A4 = { width: 210, height: 297 };
const { home } = changePage(
  { now: { placement: PLACE, sizes: { line: 0.2 }, auto: true } },
  A4,
  { width: 300, height: 300 },
  'scale',
);
const LOOK = { place: PLACE, opacity: 0.8, blend: 'multiply' } as const;
const SUNSET: Gradient = {
  ...({ type: 'linear', angle: 30 } as const),
  stops: [
    { at: 0, colour: 'ink1' },
    { at: 1, colour: '#ff880080' },
  ],
};

/** Holds every field a document can have. */
const EVERYTHING: Doc = {
  ...{ version: 2, name: 'Everything', ground: SUNSET },
  page: { ...A4, unit: 'cm', format: 'a4', margin: 12, bleed: 3, safe: 5 },
  palette: { id: 'custom', paper: '#f0ead8', inks: ['#111111', '#d8412f', '#2c5cd6'] },
  details: {
    ...{ title: 'One', artist: 'Two', album: 'Three', note: 'Four', label: 'Five' },
    ...{ catalogue: 'S-006', date: '2026', credits: 'Eight\nnine' },
  },
  sound: { id: 'demo:ballast', name: 'ballast.wav' },
  range: { from: 0.1, to: 0.9 },
  layout: { id: 'plate', title: 0.9, caption: 0.0165 },
  grid: { columns: 6, rows: 8, gutter: 4, baseline: 5, shown: true },
  guides: { across: [20, 190], down: [-10], ...(home && { home }) },
  objects: [
    {
      ...LOOK,
      ...{ kind: 'art', id: 'art', role: 'art', auto: true, family: 'script', form: 'page' },
      ...{ name: 'Mountains', locked: false, hidden: false, home, by: 'loudness' },
      pins: { x: 'both', y: 'end', elastic: true },
      params: {},
      colours: { kind: 'ramp', stops: SUNSET.stops, steps: 7 },
      mappings: [
        {
          ...{ from: 'loudness', to: 'mark.weight', input: [0.1, 0.9], output: [1, 0] },
          with: { from: 'low', how: 'most' },
          ...{ invert: true, smooth: 0.2, threshold: 0.1, curve: -0.5, steps: 4, off: true },
        },
      ],
      ...{ reading: { floor: 0.1, contrast: 1.2 }, seed: 12, line: 0.21, overprint: false },
      ...{ range: { from: 0, to: 0.5 }, sound: 'other', slip: 0.4, held: [], offset: 'place' },
    },
    {
      ...LOOK,
      ...{ kind: 'text', id: 'words', text: '{title}\nna\u00efve \u6771\u4eac \ud83c\udfb5' },
      style: {
        ...{ font: 'local:My Face', italic: true, axes: { wght: 650, opsz: 14 }, size: 9 },
        ...{ tracking: -0.02, leading: 1.1, paragraph: 0.5, case: 'upper', align: 'justify' },
        features: { ss01: 1, liga: 0 },
      },
      sizing: { mode: 'fit', lines: 3, exact: true },
      curve: { kind: 'circle', at: 90, inside: true },
      ...{ fill: 'ink2', stroke: SUNSET, strokeWidth: 0.4 },
    },
    {
      ...{ ...LOOK, kind: 'group', id: 'group', masked: true },
      children: [
        {
          ...{ ...LOOK, kind: 'shape', id: 'star', shape: 'star', points: 7, inner: 0.5 },
          ...{ corner: 2, evenOdd: true, dash: [2, 1], cap: 'round', path: 'M0 0L10 0' },
          ...{ fill: 'none', stroke: 'paper', strokeWidth: 1 },
        },
        {
          ...{ ...LOOK, kind: 'image', id: 'photo', asset: 'a1b2-c3', fit: 'contain' },
          natural: { width: 4000, height: 3000 },
          ...{ focus: { x: 0.2, y: 1 }, zoom: 1.5, treatment: 'halftone', colour: 'ink3' },
        },
      ],
    },
    {
      ...{ ...LOOK, kind: 'texture', id: 'paper', texture: 'fibres' },
      ...{ grain: 0.4, amount: 0.3, seed: 4, colour: '#000000' },
    },
  ],
};

const presetDoc = (id: string): Doc =>
  fromClassic(openingSettings({ title: 'Ballast', artist: 'Someone', note: '' }, id), {
    ...{ id: 'demo:ballast', name: 'ballast.wav' },
  });

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const read = (raw: unknown) => {
  const result = readDoc(raw);
  if (!result.ok) throw new Error(result.reason);
  return result;
};

/** The document with the parameters its artwork needs. */
const full = (): Doc => {
  const { doc } = read(copy(EVERYTHING));
  return doc;
};

describe('a document of our own', () => {
  it.each(PRESETS.map(({ id }) => id))('%s comes back as it was', (id) => {
    const doc = copy(presetDoc(id));
    expect(read(doc)).toEqual({ ok: true, doc, notes: [] });
  });

  it('comes back whole when it uses every field there is', () => {
    const doc = full();
    // Only the parameters were missing.
    const { objects, ...rest } = copy(EVERYTHING);
    const [art, ...others] = objects as [ArtObject, ...DocObject[]];
    const { params } = doc.objects[0] as ArtObject;
    expect(doc).toEqual({ ...rest, objects: [{ ...art, params }, ...others] });
    expect(readDocText(JSON.stringify(doc))).toEqual({ ok: true, doc, notes: [] });
  });
});

describe('what is not a document', () => {
  const reason = (result: ReadResult) => (result.ok ? null : result.reason);
  it('is refused with a reason', () => {
    expect(reason(readDocText('{"version": 2'))).toBe('not-json');
    expect(reason(readDocText('['.repeat(200_000)))).toBe('not-json');
    expect(reason(readDocText(' '.repeat(LIMITS.json + 1)))).toBe('too-large');
    for (const raw of [null, 3, 'doc', [], {}, { version: '2' }, { version: 2 }]) {
      expect(reason(readDoc(raw))).toBe('not-a-document');
    }
    expect(reason(readDoc({ ...EVERYTHING, version: 3 }))).toBe('newer');
    expect(reason(readDoc({ ...EVERYTHING, version: 1 }))).toBe('older');
  });
});

// biome-ignore lint/suspicious/noExplicitAny: it is made to hold what does not belong in it.
type Loose = any;

describe('what is wrong in a document', () => {
  const change = (edit: (doc: Loose) => void) => {
    const doc: Loose = copy(full());
    edit(doc);
    return read(doc);
  };
  const paths = ({ notes }: { notes: readonly { path: string }[] }) => notes.map((n) => n.path);

  it('is put right and named', () => {
    const { doc, notes } = change((raw) => {
      const { page, palette, objects } = raw;
      page.width = 1e9;
      palette.paper = 'url(https://example.com)';
      objects[1].fill = 'red';
      objects[1].extra = 1;
    });
    expect(doc.page.width).toBe(LIMITS.page.most);
    // A page may be long, but not endlessly thin.
    expect(doc.page.height).toBe(LIMITS.page.most / LIMITS.page.ratio);
    expect(doc.palette.paper).toBe('#ffffff');
    expect(doc.objects[1]).toMatchObject({ fill: 'ink1' });
    expect(paths({ notes })).toEqual(
      expect.arrayContaining(['page.width', 'page.height', 'palette.paper', 'objects.1.fill']),
    );
    expect(paths({ notes })).toContain('objects.1.extra');
  });

  it('drops objects it cannot read and keeps the others', () => {
    const { doc, notes } = change((raw) => {
      const { objects } = raw;
      objects.push({ kind: 'video' }, null, { kind: '__proto__' }, { kind: 'constructor' });
      objects.push({ ...EVERYTHING.objects[0], id: 'x', family: 'facets' });
      objects.push({ ...EVERYTHING.objects[0], id: 'y', form: 'facets' });
      objects.push({ ...LOOK, kind: 'image', id: 'z', asset: 'https://example.com/a.png' });
      objects.push({ ...LOOK, kind: 'shape', id: 's', shape: 'path', path: 'M0 0 A 1 1' });
      objects.push({ ...LOOK, kind: 'group', id: 'g', children: [] });
    });
    expect(doc.objects).toHaveLength(EVERYTHING.objects.length);
    expect(notes.filter(({ text }) => text.startsWith('Left out'))).toHaveLength(9);
  });

  it('gives an id that is used twice, also inside a group, to one object only', () => {
    const { doc } = change((raw) => {
      const { objects } = raw;
      for (const object of objects) object.id = 'star';
    });
    const ids = [...doc.objects, ...leavesOf(doc.objects)].map(({ id }) => id);
    expect(ids).toContain('star');
    expect(new Set(doc.objects.map(({ id }) => id)).size).toBe(doc.objects.length);
    expect(new Set(leavesOf(doc.objects).map(({ id }) => id)).size).toBe(5);
  });

  it('stops at too many objects and too many groups inside each other', () => {
    const star = { ...(EVERYTHING.objects[2] as GroupObject).children[0] };
    const many = change((raw) => {
      raw.objects = Array.from({ length: 5000 }, () => star);
    });
    expect(many.doc.objects).toHaveLength(LIMITS.objects);
    expect(many.notes.length).toBeLessThanOrEqual(LIMITS.notes);
    const spread = change((raw) => {
      const group = { ...LOOK, kind: 'group', id: 'g', children: Array(400).fill(star) };
      raw.objects = Array(9).fill(group);
    });
    expect(leavesOf(spread.doc.objects).length).toBeLessThan(LIMITS.objects);
    let nest: object = star;
    for (let i = 0; i < 3000; i++) nest = { ...LOOK, kind: 'group', id: 'g', children: [nest] };
    const deep = change((raw) => {
      raw.objects = [nest, star];
    });
    expect(deep.doc.objects).toHaveLength(1);
  });

  it('cannot reach the prototype of anything', () => {
    const text = JSON.stringify(full()).replace(
      '"axes":{',
      '"axes":{"__proto__":{"wght":1},"constructor":1,',
    );
    const result = readDocText(text.replace('{', '{"__proto__":{"polluted":true},'));
    expect(result.ok).toBe(true);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    if (result.ok) expect(Object.getPrototypeOf(result.doc)).toBe(Object.prototype);
  });

  it('keeps an artwork from being drawn with endlessly fine lines', () => {
    const { doc } = change((raw) => {
      raw.objects[0].line = 1e-9;
    });
    const request = requestOf(doc.objects[0] as ArtObject, doc);
    expect(Math.max(request.box.width, request.box.height)).toBeLessThanOrEqual(3 * LIMITS.units);
  });

  it('leaves out characters that no file format can hold', () => {
    const { doc } = change((raw) => {
      raw.name = 'a\u0000b\ud800c\u0008\ud83c\udfb5';
    });
    expect(doc.name).toBe('abc\ud83c\udfb5');
  });
});

describe('documents damaged at random', () => {
  let faces: Typefaces;
  beforeAll(async () => {
    faces = await classicTypefaces();
  });

  const JUNK: readonly unknown[] = [
    ...[null, true, false, 0, -1, 0.5, 1e300, -1e300, 5e-324, 1e9, 'x', '', 'none', 'ink9'],
    ...['__proto__', [], {}, [[]], [1, 2, 3], { stops: [] }, '\ud800', 'NaN', '{title}'],
  ];

  /** Every place in a value where something could be replaced. */
  function places(value: unknown, out: [Record<string, unknown>, string][] = []) {
    if (typeof value !== 'object' || value === null) return out;
    for (const key of Object.keys(value)) {
      out.push([value as Record<string, unknown>, key]);
      places((value as Record<string, unknown>)[key], out);
    }
    return out;
  }

  const damage = (doc: unknown, random: () => number): unknown => {
    const raw = copy(doc);
    for (let n = 1 + Math.floor(random() * 6); n > 0; n--) {
      const all = places(raw);
      const [holder, key] = all[Math.floor(random() * all.length)] as (typeof all)[number];
      const what = random();
      const other = all[Math.floor(random() * all.length)] as (typeof all)[number];
      if (what < 0.2) delete holder[key];
      else if (what < 0.35) holder[key] = copy(other[0][other[1]] ?? null);
      else if (what < 0.5 && typeof holder[key] === 'number') {
        holder[key] =
          (holder[key] as number) * 10 ** (random() * 12 - 6) * (random() < 0.3 ? -1 : 1);
      } else holder[key] = copy(JUNK[Math.floor(random() * JUNK.length)]);
    }
    return raw;
  };

  const finite = (value: unknown, path = ''): void => {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`${path}: ${value}`);
    if (typeof value === 'object' && value !== null) {
      for (const [key, item] of Object.entries(value)) finite(item, `${path}.${key}`);
    }
  };

  it('still open, read the same a second time, and can be drawn', () => {
    const random = createRandom(20_261_224);
    const sound = demoMap('ballast');
    const sources = [full(), ...PRESETS.slice(0, 6).map(({ id }) => presetDoc(id))];
    let opened = 0;
    for (let n = 0; n < 4000; n++) {
      const raw = damage(sources[n % sources.length], random);
      const result = readDoc(raw);
      if (!result.ok) continue;
      opened++;
      const { doc } = result;
      const saved = JSON.stringify(doc);
      const again = readDocText(saved);
      expect(again, JSON.stringify(raw)).toEqual({ ok: true, doc, notes: [] });
      if (n % 4) continue;
      const began = performance.now();
      const { scene } = evaluate(doc, { faces, sound: () => sound, art: () => [] });
      expect(performance.now() - began, saved).toBeLessThan(2000);
      finite(scene.nodes);
    }
    expect(opened).toBeGreaterThan(3000);
  });

  it('ask only for artwork that can be made', () => {
    const random = createRandom(7);
    const sound = demoMap('ballast');
    const art = { ...full().objects[0], place: PLACE } as ArtObject;
    for (let n = 0; n < 60; n++) {
      const preset = presetDoc(PRESETS[n % PRESETS.length]?.id ?? '');
      const own = preset.objects[0] as ArtObject;
      const doc = { ...preset, objects: [damage(n % 2 ? own : { ...art, ...own }, random)] };
      const result = readDoc(copy(doc));
      if (!result.ok) continue;
      for (const object of leavesOf(result.doc.objects)) {
        if (object.kind !== 'art') continue;
        const began = performance.now();
        generate(sound, requestOf(object, result.doc));
        const text = `${object.family} ${object.form} ${JSON.stringify(object.params)}`;
        expect(performance.now() - began, text).toBeLessThan(5000);
      }
    }
  });
});
