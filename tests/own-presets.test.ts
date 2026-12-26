import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject, Doc, DocObject } from '../src/doc/types.ts';
import { finishOf, setFinish } from '../src/editor/finish.ts';
import { newImage, newShape, newText } from '../src/editor/make.ts';
import {
  asPreset,
  hasNewer,
  presetFrom,
  readPresets,
  wear,
  writePresets,
} from '../src/editor/ownPresets.ts';
import * as pages from '../src/editor/page.ts';
import { PRESETS } from '../src/editor/presets.ts';
import { insert, walk } from '../src/editor/tree.ts';
import { factsOf, NO_PRESET_WISH, presetsFor } from '../src/presets/shelf.ts';
import { evaluate } from '../src/scene/evaluate.ts';
import { newId, Store } from '../src/storage/store.ts';
import { MINE, PresetShelf } from '../src/studio/presetShelf.ts';
import { openingDoc } from '../src/studio/start.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

let faces: Typefaces;
beforeAll(async () => {
  faces = await classicTypefaces();
});
const see = (doc: Doc) => evaluate(doc, { faces, sound: () => demoMap('ballast'), art: () => [] });
const all = (doc: Doc): DocObject[] => [...walk(doc.objects)].map(({ object }) => object);
const roleOf = <T extends DocObject>(doc: Doc, role: string) =>
  all(doc).find((object) => object.role === role) as T;
const named = (id: string) => {
  const found = PRESETS.find((one) => one.id === id);
  if (!found) throw new RangeError(id);
  return found;
};
const place = { x: 60, y: 90, width: 40, height: 30, turn: 15, flipX: false, flipY: false };

/** A sheet somebody has worked on: a look, a shape and a picture of their own, and a finish. */
const worked = (): Doc => {
  const sheet = named('quartet').apply(openingDoc());
  const shape = { ...newShape(sheet, 'ellipse', place), id: 'dot' };
  const image = newImage(sheet, 'p-secret', { width: 30, height: 20 });
  return setFinish(insert(insert(sheet, [shape]), [image]), 'riso');
};
const target = (): Doc => {
  const doc = openingDoc();
  const details = { title: 'Other words', artist: 'Somebody' };
  const own = { ...newText(doc, 20, 20, { text: 'Mine' }), id: 'mine' };
  return insert({ ...doc, name: 'Target', details, sound: { id: 's-1', name: 'x' } }, [own]);
};

describe("a person's own preset", () => {
  it('holds how a sheet looks and nothing of what it says', () => {
    const preset = presetFrom(worked(), 'Mine');
    expect(preset).toMatchObject({ name: 'Mine', details: {}, sound: null });
    expect(JSON.stringify(preset)).not.toContain('p-secret');
    expect(JSON.stringify(preset)).not.toMatch(/Ballast|ballast/);
    expect(readDoc(JSON.parse(JSON.stringify(preset)))).toEqual({
      ok: true,
      doc: preset,
      notes: [],
    });
  });

  it('gives its look to another sheet, whose words and additions stay', () => {
    const preset = presetFrom(worked(), 'Mine');
    const before = target();
    const after = wear(before, preset);
    expect(after).toMatchObject({
      ...{ name: 'Target', details: before.details, sound: before.sound, range: before.range },
      ...{ palette: preset.palette, layout: preset.layout },
    });
    expect(after.page.width).toBe(before.page.width);
    expect(finishOf(after)).toBe('riso');
    expect(after.objects.find(({ id }) => id === 'mine')).toEqual(
      before.objects.find(({ id }) => id === 'mine'),
    );
    const { family, form } = roleOf<ArtObject>(after, 'art');
    expect(`${family}/${form}`).toBe('hatch/vessels');
    expect(new Set(all(after).map(({ id }) => id)).size).toBe(all(after).length);
    expect(readDoc(JSON.parse(JSON.stringify(after)))).toEqual({ ok: true, doc: after, notes: [] });
    // The finish lies over what was added by hand as well.
    expect(after.objects.at(-1)?.id).toMatch(/^finish/);
  });

  it('looks the same as the sheet it was made of', () => {
    const sheet = setFinish(named('lakeside').apply(openingDoc()), 'copy');
    const again = wear(sheet, presetFrom(sheet, 'Same'));
    const [one, two] = [see(sheet), see(again)];
    for (const [id, object] of one.objects) {
      expect(two.objects.get(id)?.place, id).toEqual(object.place);
    }
    expect(again.palette).toEqual(sheet.palette);
  });

  it('leaves with everything it brought when another one is used', () => {
    const worn = wear(target(), presetFrom(worked(), 'Mine'));
    expect(all(worn).filter(({ brought }) => brought).length).toBeGreaterThan(0);
    for (const next of [
      named('tonhalle').apply(worn),
      wear(worn, presetFrom(named('tonhalle').apply(openingDoc()), 'Plain')),
    ]) {
      expect(all(next).filter(({ brought }) => brought)).toEqual([]);
      expect(all(next).some(({ kind }) => kind === 'shape')).toBe(false);
      expect(next.objects.some(({ id }) => id === 'mine')).toBe(true);
    }
  });

  it('does not collect more objects each time it is used', () => {
    const preset = presetFrom(worked(), 'Mine');
    const once = wear(target(), preset);
    const twice = wear(once, preset);
    expect(all(twice)).toHaveLength(all(once).length);
    expect(see(twice).objects.size).toBe(see(once).objects.size);
  });

  it('keeps its proportions on a sheet of another size', () => {
    const preset = presetFrom(worked(), 'Mine');
    const doc = target();
    const small = pages.setSize(doc, see(doc), { width: 100, height: 125 }, 'reflow');
    const by = 100 / preset.page.width;
    const worn = wear(small, preset);
    expect(roleOf<ArtObject>(worn, 'art').line).toBeCloseTo(
      roleOf<ArtObject>(preset, 'art').line * by,
      9,
    );
    const dot = all(worn).find(({ kind, brought }) => kind === 'shape' && brought);
    expect(dot?.place.width).toBeCloseTo(place.width * by, 6);
    expect(worn.page.margin).toBeCloseTo(preset.page.margin * by, 6);
  });

  it('works without a layout and without an artwork', () => {
    const sheet = pages.emptied(openingDoc());
    const dot = { ...newShape(sheet, 'rect', place), id: 'dot' };
    const preset = presetFrom(insert(sheet, [dot]), 'Bare');
    const worn = wear(target(), preset);
    expect(worn.layout).toBeNull();
    expect(worn.objects).toHaveLength(2);
    const own = asPreset({ id: 'x', name: 'Bare', group: '', made: 0, doc: preset });
    expect(factsOf(own).says).toBe('No artwork · By hand');
  });
});

describe('a file of presets', () => {
  it('comes back as it was', () => {
    const doc = presetFrom(worked(), 'Mine');
    const list = [{ name: 'Mine', group: 'Label work', doc }];
    expect(readPresets(writePresets(list))).toEqual(list);
    // One with a drawing nobody knows is read in part, and says so.
    const odd = writePresets(list).replace(/"family":"[a-z]+"/, '"family":"nothing"');
    expect(readPresets(odd)[0]?.partly).toBe(true);
  });

  it('can also be a document, of which only the look is taken', () => {
    const [plain] = readPresets(JSON.stringify(worked()));
    const [packed] = readPresets(JSON.stringify({ document: worked(), pictures: {} }));
    expect(plain?.doc.details).toEqual({});
    expect(packed).toEqual(plain);
    expect(plain?.name).toBe('Ballast');
  });

  it('gives nothing when it is something else', () => {
    for (const odd of ['', 'x', 'null', '7', '[]', '{}', '{"presets":[null,1,{"document":{}}]}']) {
      expect(readPresets(odd), odd).toEqual([]);
      expect(hasNewer(odd), odd).toBe(false);
    }
    const later = JSON.stringify({ presets: [{ document: { ...worked(), version: 99 } }] });
    expect(readPresets(later)).toEqual([]);
    expect(hasNewer(later)).toBe(true);
  });
});

describe('the shelf', () => {
  it('keeps, groups, changes, removes and restores', async () => {
    const store = await Store.open(newId());
    const shelf = new PresetShelf(store);
    const one = await shelf.make(worked(), 'One');
    await shelf.make(worked(), 'Two');
    expect(shelf.groups()).toMatchObject([{ id: 'own:', name: MINE }]);
    await shelf.change(one.id, { name: 'Uno', group: 'Label work' });
    const other = new PresetShelf(store);
    await other.load();
    expect(other.groups().map(({ name, presets }) => [name, presets.map((p) => p.name)])).toEqual([
      [MINE, ['Two']],
      ['Label work', ['Uno']],
    ]);
    const gone = await other.remove(one.id);
    await shelf.load();
    expect(shelf.all.map(({ name }) => name)).toEqual(['Two']);
    if (!gone) throw new Error('It was not there.');
    await other.restore(gone);
    await shelf.load();
    expect(shelf.all).toHaveLength(2);
    store.close();
  });

  it('goes on without storage, and says that it is not kept', async () => {
    const store = await Store.open(newId());
    const shelf = new PresetShelf(store);
    store.close();
    await shelf.make(worked(), 'One');
    expect(shelf.kept).toBe(false);
    expect(shelf.groups()[0]?.says).toBe('They last until this page closes.');
    expect(shelf.all).toHaveLength(1);
  });

  it('is searched together with the presets of the studio', async () => {
    const shelf = new PresetShelf(null);
    await shelf.make(worked(), 'Quarry');
    const names = (wish: object) =>
      presetsFor({ ...NO_PRESET_WISH, ...wish }, shelf.groups()).flatMap(({ presets }) =>
        presets.map(({ name }) => name),
      );
    expect(names({})[0]).toBe('Quarry');
    expect(names({ query: 'quarry' })).toEqual(['Quarry']);
    expect(names({ query: 'vessels' })).toContain('Quarry');
    expect(names({ colour: 'finish' })).toContain('Quarry');
    expect(names({ collection: 'own:' })).toEqual(['Quarry']);
    expect(names({ use: 'Poster' })).not.toContain('Quarry');
  });
});
