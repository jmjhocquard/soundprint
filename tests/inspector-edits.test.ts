import { beforeAll, describe, expect, it } from 'vitest';
import { ALL_FAMILIES, type FamilyId, familyOf } from '../src/art/families.ts';
import { generate } from '../src/art/generate.ts';
import { newMapping } from '../src/art/mapping.ts';
import { docFile, readDocFile } from '../src/desk/files.ts';
import { pictureName } from '../src/desk/pictures.ts';
import { fromClassic } from '../src/doc/classic.ts';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject, Doc, Leaf, Paint, ShapeObject, TextObject } from '../src/doc/types.ts';
import { adjust } from '../src/editor/adjust.ts';
import * as art from '../src/editor/artwork.ts';
import {
  middleOf,
  newArt,
  newImage,
  newShape,
  newText,
  newTexture,
  startOf,
} from '../src/editor/make.ts';
import * as paints from '../src/editor/paint.ts';
import * as shapes from '../src/editor/shape.ts';
import { find, rebuild } from '../src/editor/tree.ts';
import * as type from '../src/editor/type.ts';
import { setShows, showsOf, wordsOf } from '../src/editor/words.ts';
import { CATALOGUE } from '../src/fonts/catalogue.ts';
import { nearestFace } from '../src/fonts/library.ts';
import { type Evaluated, evaluate } from '../src/scene/evaluate.ts';
import { PRESETS } from '../src/sheet/presets.ts';
import { openingSettings } from '../src/studio/settings.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { DEMO_IDS, demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});
const see = (doc: Doc): Evaluated =>
  evaluate(doc, { faces, sound: () => demoMap('ballast'), art: () => [] });
const sheet = (): Doc =>
  fromClassic(
    openingSettings({ title: 'Ballast', artist: 'Someone', note: 'Side A' }, PRESETS[1]?.id ?? ''),
    { id: 'ballast', name: 'ballast.wav' },
  );
/** What comes back when a document is saved and opened. */
const reopened = (doc: Doc) => readDoc(JSON.parse(JSON.stringify(doc)));
const expectKept = (doc: Doc) => expect(reopened(doc)).toEqual({ ok: true, doc, notes: [] });

const FORMS = ALL_FAMILIES.flatMap(({ id, forms }) =>
  forms.map((form) => [id as FamilyId, form.id] as const),
);
const drawing = (object: ArtObject, demo: (typeof DEMO_IDS)[number]) =>
  generate(demoMap(demo), {
    ...{ family: object.family, form: object.form, params: object.params },
    ...{ reading: object.reading, seed: object.seed, mappings: object.mappings },
    ...{ inks: { by: object.by, steps: 3, ramp: false }, unit: 1 },
    ...{ range: { from: 0, to: 1 }, box: { x: 0, y: 0, width: 600, height: 750 } },
  });

describe('an artwork', () => {
  const doc = sheet();
  const base = newArt(doc, 'strata', 'moments', middleOf(doc, 0.6));
  const held: ArtObject = {
    ...base,
    held: ['rows', 'weight'],
    mappings: [newMapping('loudness', 'relief'), newMapping('low', 'mark.weight')],
  };

  it.each(FORMS)('draws something after a change to %s/%s, and is kept', (family, form) => {
    const changed = art.setFamily(held, family, form);
    expect([changed.family, changed.form]).toEqual([family, form]);
    const specs = art.paramsOf(family, form);
    for (const { id, min, max } of specs) {
      expect(changed.params[id], id).toBeGreaterThanOrEqual(min);
      expect(changed.params[id], id).toBeLessThanOrEqual(max);
    }
    expect(DEMO_IDS.some((demo) => drawing(changed, demo).length > 0)).toBe(true);
    expectKept({ ...doc, objects: [...doc.objects, changed] });
  });

  it('keeps what a person set when only the form changes, and moves the rest', () => {
    const [one, two] = familyOf('wave').forms.map(({ id }) => id) as [string, string];
    const wave = art.setFamily(base, 'wave', one);
    const set = art.setReading(art.setParam(wave, 'reach', 0.77), { floor: 0.33 });
    const other = art.setForm(set, two);
    expect(other.params.reach).toBe(0.77);
    expect(other.reading.floor).toBe(0.33);
    expect(other.reading.contrast).toBe(startOf('wave', two).reading.contrast);
    const { reach: _, ...rest } = other.params;
    const { reach: __, ...start } = startOf('wave', two).params;
    expect(rest).toEqual(start);
    expect(art.setForm(other, one)).toEqual(set);
    expect(art.resetForm(set).params).toEqual(wave.params);
  });

  it('keeps the mappings and locks that still mean something in another family', () => {
    const changed = art.setFamily(held, 'wave');
    expect(changed.mappings.map(({ to }) => to)).toEqual(['mark.weight']);
    expect(art.setFamily(held, 'optic').held).toEqual(['weight']);
    expect(art.setFamily({ ...held, held: ['relief'] }, 'wave')).not.toHaveProperty('held');
  });

  it('leaves an artwork alone when nothing changes', () => {
    expect(art.setFamily(held, 'strata')).toBe(held);
    expect(art.setForm(held, 'moments')).toBe(held);
    expect(art.setForm(held, 'nonsense')).toBe(held);
  });

  it('stays in the layout whatever is drawn in it', () => {
    const shown = see(doc);
    const [id] = [...shown.objects].find(([, leaf]) => leaf.kind === 'art') as [string, Leaf];
    const next = adjust(doc, shown, [id], (leaf) => art.setFamily(leaf as ArtObject, 'liquid'));
    expect(find(next, id)).toMatchObject({ auto: true, family: 'liquid' });
    expect(see(next).objects.get(id)?.place).toEqual(shown.objects.get(id)?.place);
    expectKept(next);
  });

  it('never repeats a version soon', () => {
    const seeds = new Set<number>([0]);
    for (let seed = 0, i = 0; i < 500; i++) {
      seed = art.nextSeed(seed);
      expect(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff).toBe(true);
      seeds.add(seed);
    }
    expect(seeds.size).toBe(501);
  });
});

describe('the colours of an artwork', () => {
  const { palette } = sheet();
  const withColours = (colours: ArtObject['colours']): Doc => {
    const doc = sheet();
    const object = newArt(doc, 'wave', 'column', middleOf(doc, 0.5));
    return { ...doc, objects: [...doc.objects, { ...object, colours }] };
  };

  it('go from inks to a gradient and back', () => {
    const inks = { kind: 'inks', colours: ['ink1', 'ink2', 'ink3'] } as const;
    const ramp = art.setColourKind(inks, 'ramp', palette);
    expect(ramp).toMatchObject({ kind: 'ramp', steps: 8 });
    expectKept(withColours(ramp));
    const back = art.setColourKind(ramp, 'inks', palette);
    expect(back.kind === 'inks' && [...back.colours].sort()).toEqual(['ink1', 'ink2', 'ink3']);
    expect(art.setColourKind(ramp, 'ramp', palette)).toBe(ramp);
  });

  it('always have two ends in a gradient, even with one ink', () => {
    const one = { ...palette, inks: ['#101010'] };
    const ramp = art.setColourKind({ kind: 'inks', colours: ['ink1'] }, 'ramp', one);
    expect(ramp.kind === 'ramp' && ramp.stops.map(({ at }) => at)).toEqual([0, 1]);
  });

  it('can be added up to the limit and taken away down to one', () => {
    let colours: ArtObject['colours'] = { kind: 'inks', colours: ['ink1'] };
    for (let i = 0; i < 40; i++) colours = art.addColour(colours, palette);
    expect(colours.kind === 'inks' && colours.colours.length).toBe(art.MOST_COLOURS);
    expectKept(withColours(colours));
    for (let i = 0; i < 40; i++) colours = art.dropColour(colours, 0);
    expect(colours.kind === 'inks' && colours.colours.length).toBe(1);
  });
});

describe('a paint', () => {
  const { palette } = sheet();
  const filled = (fill: Paint): Doc => {
    const doc = sheet();
    return adjust(doc, see(doc), ['title'], (leaf) => ({ ...leaf, fill }) as Leaf);
  };

  it('keeps its colour as it turns from one kind into another', () => {
    const linear = paints.toKind('#aa3311', 'linear', palette);
    expect(paints.kindOf(linear)).toBe('linear');
    expect(paints.kindOf(paints.toKind(linear, 'radial', palette))).toBe('radial');
    expect(paints.toKind(linear, 'solid', palette)).toBe('#aa3311');
    expect(paints.toKind('none', 'solid', palette)).toBe('ink1');
    for (const paint of ['none', 'paper', '#12345678', linear] as Paint[]) {
      expectKept(filled(paint));
    }
  });

  it('writes an opacity only where there is one', () => {
    expect(paints.withAlpha('#ABCDEF', 1)).toBe('#abcdef');
    expect(paints.withAlpha('#abcdef', 0.5)).toBe('#abcdef80');
    expect(paints.withAlpha('#abcdef12', 0)).toBe('#abcdef00');
    expect(paints.describe('#abcdef80')).toBe('#ABCDEF, 50%');
    expect(paints.describe('ink1')).toBe('Main ink');
  });

  it('gets a new stop in the widest gap, in the colour that was there', () => {
    const stops = [
      { at: 0.2, colour: '#000000' },
      { at: 0, colour: '#ffffff' },
      { at: 1, colour: '#000000' },
    ];
    const { stops: next, index } = paints.addStop(stops, palette);
    expect(next.map(({ at }) => at)).toEqual([0, 0.2, 0.6, 1]);
    expect(next[index]).toEqual({ at: 0.6, colour: '#000000' });
    let many: readonly { at: number; colour: string }[] = stops;
    for (let i = 0; i < 30; i++) many = paints.addStop(many, palette).stops;
    expect(many).toHaveLength(paints.MOST_STOPS);
    expectKept(filled({ type: 'linear', angle: 0, stops: many }));
    for (let i = 0; i < 30; i++) many = paints.dropStop(many, 0);
    expect(many).toHaveLength(2);
  });

  it('is the same after two reversals', () => {
    const stops = [
      { at: 0, colour: 'paper' },
      { at: 0.3, colour: 'ink1' },
      { at: 1, colour: 'ink2' },
    ];
    expect(paints.reversed(stops).map(({ at }) => at)).toEqual([0, 0.7, 1]);
    expect(paints.reversed(paints.reversed(stops))).toEqual(stops);
  });
});

describe('the type of a text', () => {
  const doc = sheet();
  const plain = newText(doc, 50, 50, { text: 'Night office' });
  const familyOfFont = (id: string) =>
    CATALOGUE.find((item) => item.id === id) as (typeof CATALOGUE)[0];

  it('can be any named cut of any font, and is kept', () => {
    const texts: TextObject[] = [];
    for (const family of CATALOGUE) {
      const moved = type.setFont(plain, family);
      expect(moved.style.font).toBe(family.id);
      const cuts = type.cutsOf(family);
      expect(new Set(cuts.map(({ name }) => name)).size, family.id).toBe(cuts.length);
      const faces = new Set(cuts.map((cut) => nearestFace(family, type.setCut(moved, cut).style)));
      // Every file of a family can be reached by name.
      expect(faces.size, family.id).toBe(family.faces.length);
      for (const cut of cuts) {
        const chosen = type.setCut(moved, cut);
        expect(type.cutOf(cuts, chosen.style)?.name, `${family.id} ${cut.name}`).toBe(cut.name);
      }
      texts.push({ ...type.setCut(moved, cuts.at(-1) as type.NamedCut), id: `t-${family.id}` });
    }
    expectKept({ ...doc, objects: texts });
  });

  it('takes along what the next font can do, and nothing else', () => {
    const schibsted = familyOfFont('schibsted-grotesk');
    const heavy = type.setAxis(type.setFont(plain, schibsted), 'wght', 640);
    const odd = type.setStyle(heavy, { italic: true, axes: { wght: 640, SOFT: 50 } });
    const gloock = type.setFont(odd, familyOfFont('gloock'));
    expect(gloock.style).toMatchObject({ italic: false, axes: { wght: 400 } });
    const back = type.setFont(odd, schibsted);
    expect(back.style.axes).toEqual({ wght: 640 });
    expect(back.style.italic).toBe(schibsted.faces.some(({ italic }) => italic));
  });

  it('switches features on and off without leaving anything behind', () => {
    const off = type.setFeature(plain, 'liga', false);
    expect(off.style.features).toEqual({ liga: 0, clig: 0 });
    expect(type.setFeature(off, 'liga', true).style.features).toEqual({});
    const old = type.setFeature(type.setFeature(plain, 'lnum', true), 'onum', true);
    expect(old.style.features).toEqual({ onum: 1 });
  });

  it('keeps its size when the box changes its ways', () => {
    const shown = see(doc);
    const title = shown.objects.get('title') as TextObject;
    const block = shown.blocks.get('title');
    expect(title.sizing.mode).toBe('fit');
    for (const mode of ['natural', 'width', 'box'] as const) {
      const next = adjust(doc, shown, ['title'], (leaf) =>
        type.setSizing(leaf as TextObject, mode, block),
      );
      const after = see(next).blocks.get('title');
      expect(after?.size, mode).toBeCloseTo(block?.size as number, 6);
      expect(after?.lines.map(({ text }) => text)).toEqual(block?.lines.map(({ text }) => text));
      expectKept(next);
    }
  });

  it('leaves the layout only for what the layout decides', () => {
    const shown = see(doc);
    const stays = (change: (object: TextObject) => TextObject) => {
      const next = adjust(doc, shown, ['title'], (leaf) => change(leaf as TextObject));
      expectKept(next);
      return find(next, 'title')?.auto ?? false;
    };
    expect(stays((object) => type.setStyle(object, { tracking: 0.05 }))).toBe(true);
    expect(stays((object) => type.setStyle(object, { case: 'lower' }))).toBe(true);
    expect(stays((object) => type.setFont(object, familyOfFont('gloock')))).toBe(true);
    expect(stays((object) => type.setSize(object, 20))).toBe(false);
    const given = shown.arranged.get('title')?.fill;
    expect(stays((object) => ({ ...object, fill: '#ff0000' }))).toBe(given === undefined);
  });

  it('bends round a circle that holds the words, and back', () => {
    const shown = see(doc);
    const block = shown.blocks.get('title');
    const round = adjust(doc, shown, ['title'], (leaf) =>
      type.setCurve(leaf as TextObject, 'circle', block, doc.page),
    );
    expectKept(round);
    const title = see(round).objects.get('title') as TextObject;
    expect(title.place.width).toBe(title.place.height);
    // The words go round once at most, and nothing of them leaves the sheet.
    const share = title.style.size / (block?.size as number);
    expect((block?.width as number) * share).toBeLessThan(title.place.width * Math.PI);
    const reach = title.place.width / 2 + title.style.size;
    for (const [at, length] of [
      [title.place.x, doc.page.width],
      [title.place.y, doc.page.height],
    ] as const) {
      expect(at - reach).toBeGreaterThan(-1e-6);
      expect(at + reach).toBeLessThan(length + 1e-6);
    }
    const straight = adjust(round, see(round), ['title'], (leaf) =>
      type.setCurve(leaf as TextObject, null, undefined, doc.page),
    );
    expect(find(straight, 'title')).not.toHaveProperty('curve');
    expectKept(straight);
  });
});

describe('what a text shows', () => {
  it('can be a detail, a figure or words of its own', () => {
    const doc = sheet();
    const start = see(doc);
    const own = setShows(doc, start, 'title', 'own');
    expect(wordsOf(own, 'title')).toEqual({ value: 'Ballast', field: null });
    const length = setShows(own, see(own), 'title', 'length');
    const shown = see(length)
      .blocks.get('title')
      ?.lines.map(({ text }) => text);
    expect(shown?.join('')).toMatch(/^\d+:\d\d$/);
    const album = setShows(length, see(length), 'title', 'album');
    expect(showsOf((find(album, 'title') as TextObject).text)).toBe('album');
    // Nothing is there to be cut loose, and an empty text could not be found again.
    const empty = setShows(album, see(album), 'title', 'own');
    expect(wordsOf(empty, 'title')?.value).toBe('Text');
    for (const next of [own, length, album, empty]) expectKept(next);
    expect(setShows(doc, start, 'title', 'title')).toBe(doc);
  });
});

describe('a shape', () => {
  const doc = sheet();
  const kinds = shapes.KINDS.map(({ id }) => id).filter((id) => id !== 'path');

  it.each(kinds)('turns from %s into any other, stays visible and is kept', (from) => {
    for (const to of kinds) {
      const made = newShape(doc, from, { ...middleOf(doc, 0.3), height: from === 'line' ? 1 : 40 });
      const next = shapes.setKind(made, to, 0.5);
      expect(next.shape).toBe(to);
      const seen = to === 'line' ? next.stroke : next.fill === 'none' ? next.stroke : next.fill;
      expect(seen, `${from} to ${to}`).toBe('ink1');
      if (next.stroke !== 'none') expect(next.strokeWidth).toBeGreaterThan(0);
      if (to !== 'line') expect(next.place.height).toBeGreaterThan(5);
      expectKept({ ...doc, objects: [...doc.objects, next] });
    }
  });

  it('has patterns that can be told from each other', () => {
    const line: ShapeObject = newShape(doc, 'line', middleOf(doc, 0.3));
    for (const { id } of shapes.DASHES) {
      const next = shapes.setDash(line, id);
      expect(shapes.dashOf(next)).toBe(id);
      expectKept({ ...doc, objects: [next] });
    }
    expect(shapes.dashOf({ ...line, dash: [1, 1, 5] })).toBeNull();
    expect(shapes.setDash(shapes.setDash(line, 'dashes'), 'solid')).toEqual(line);
  });
});

describe('a document with pictures', () => {
  const doc = sheet();
  const wide = newImage(doc, 'p-0123', { width: 3000, height: 1000 });
  const twice = { ...wide, id: 'again' };
  const lost = newImage({ ...doc, objects: [wide] }, 'p-lost', { width: 10, height: 900 });
  const full: Doc = { ...doc, objects: [...doc.objects, wide, twice, lost, newTexture(doc)] };
  // Longer than one part, and no multiple of three.
  const bytes = Uint8Array.from({ length: 50_000 }, (_, i) => (i * 31) % 256);
  const picture = new Blob([bytes], { type: 'image/png' });
  const packed = () => docFile(full, (asset) => (asset === 'p-0123' ? picture : undefined));

  it('puts them on the sheet whole and in proportion', () => {
    for (const { place, natural } of [wide, lost]) {
      expect(place.width / place.height).toBeCloseTo(natural.width / natural.height, 9);
      expect(place.width).toBeLessThan(doc.page.width);
      expect(place.height).toBeLessThan(doc.page.height);
    }
    expectKept(full);
  });

  it('brings each back once, bit for bit', async () => {
    const { read, pictures } = await readDocFile(await packed());
    // Under a name made from its contents, whatever the file calls it.
    const name = await pictureName(picture);
    const renamed = rebuild(full, (object) =>
      object.kind === 'image' && object.asset === 'p-0123' ? { ...object, asset: name } : object,
    );
    expect(read).toEqual({ ok: true, doc: renamed, notes: [] });
    expect([...pictures.keys()]).toEqual([name]);
    const back = pictures.get(name) as Blob;
    expect(back.type).toBe('image/png');
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(bytes);
  });

  it('stays a plain document without any', async () => {
    const file = await docFile(doc, () => undefined);
    expect(JSON.parse(await file.text())).toEqual(doc);
    const { read, pictures } = await readDocFile(file);
    expect(read).toEqual({ ok: true, doc, notes: [] });
    expect(pictures.size).toBe(0);
  });

  it('takes along what was measured in a sound, and nothing that was not asked for', async () => {
    const map = demoMap('ballast');
    const drawn: Doc = { ...doc, sound: { id: 's-1', name: 'mine.wav' } };
    const soundOf = (id: string) => (id === 's-1' ? { name: 'mine.wav', map } : null);
    const file = await docFile(drawn, () => undefined, soundOf);
    const { read, sounds } = await readDocFile(file);
    expect(read).toEqual({ ok: true, doc: drawn, notes: [] });
    expect([...sounds]).toEqual([['s-1', { name: 'mine.wav', map }]]);
    // A demo is made again wherever the file is opened.
    const demo = await docFile(
      doc,
      () => undefined,
      () => ({ name: 'Ballast', map }),
    );
    expect(JSON.parse(await demo.text())).toEqual(doc);
    const good = JSON.parse(await file.text());
    const from = async (given: unknown) =>
      (await readDocFile(new Blob([JSON.stringify({ ...good, sounds: given })]))).sounds.size;
    expect(await from({ other: good.sounds['s-1'] })).toBe(0);
    for (const odd of [null, [], 'x', { 's-1': null }, { 's-1': { map: { frames: 1 } } }]) {
      expect(await from(odd), JSON.stringify(odd)).toBe(0);
    }
  });

  it('takes nothing but pictures that the document shows', async () => {
    const good = JSON.parse(await (await packed()).text());
    const from = async (pictures: unknown) => {
      const file = new Blob([JSON.stringify({ ...good, pictures })]);
      const { read, pictures: found } = await readDocFile(file);
      expect(read.ok).toBe(true);
      return [...found.keys()];
    };
    const data = good.pictures['p-0123'];
    expect(await from({ 'p-0123': data, other: data })).toEqual([await pictureName(picture)]);
    for (const bad of [
      'https://example.com/a.png',
      'data:image/svg+xml;base64,PHN2Zz4=',
      'data:text/html;base64,PGI+',
      'data:image/png;base64,abc',
      'data:image/png;base64,ab*=',
      7,
      null,
    ]) {
      expect(await from({ 'p-0123': bad }), String(bad)).toEqual([]);
    }
    for (const odd of [null, [], 'x', 3]) expect(await from(odd)).toEqual([]);
    const { read } = await readDocFile(new Blob(['{"document":']));
    expect(read).toEqual({ ok: false, reason: 'not-json' });
  });
});
