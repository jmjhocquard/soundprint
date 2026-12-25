import { describe, expect, it } from 'vitest';
import { readDoc } from '../src/doc/read.ts';
import type { ArtObject, Doc, TextureObject } from '../src/doc/types.ts';
import { FINISHES, finishOf, setFinish } from '../src/editor/finish.ts';
import { group, remove, update } from '../src/editor/tree.ts';
import { openingDoc } from '../src/studio/start.ts';

const artOf = (doc: Doc) => doc.objects.find(({ kind }) => kind === 'art') as ArtObject;
const surfaces = (doc: Doc) =>
  doc.objects.filter((object): object is TextureObject => object.kind === 'texture');

describe('a print finish', () => {
  it('is made of layers on top, in a document that can be read again', () => {
    const plain = openingDoc();
    expect(finishOf(plain)).toBe('none');
    for (const { id, surfaces: wanted, slip } of FINISHES) {
      const doc = setFinish(plain, id);
      expect(finishOf(doc)).toBe(id);
      expect(doc.objects.slice(0, plain.objects.length).map((object) => object.id)).toEqual(
        plain.objects.map((object) => object.id),
      );
      expect(surfaces(doc).map(({ name }) => name)).toEqual(wanted.map(({ name }) => name));
      expect(surfaces(doc).every(({ locked }) => locked)).toBe(true);
      expect((artOf(doc).slip ?? 0) > 0).toBe(slip > 0);
      expect(readDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ ok: true, doc, notes: [] });
      // Choosing it again does nothing, and none takes all of it away.
      expect(setFinish(doc, id)).toBe(doc);
      expect(setFinish(doc, 'none')).toEqual(plain);
    }
  });

  it('takes the place of another one, wherever its layers were put', () => {
    let doc = setFinish(openingDoc(), 'riso');
    const [first] = surfaces(doc);
    doc = group(doc, [first?.id as string, artOf(doc).id]).doc;
    const next = setFinish(doc, 'copy');
    expect(finishOf(next)).toBe('copy');
    expect(JSON.stringify(next)).not.toContain('Drum grain');
  });

  it('is one of its own once a person throws a layer away', () => {
    const doc = setFinish(openingDoc(), 'riso');
    const fewer = remove(doc, [surfaces(doc)[0]?.id as string]);
    expect(finishOf(fewer)).toBeNull();
    expect(finishOf(setFinish(fewer, 'none'))).toBe('none');
  });

  it('leaves a misprint alone that a person set, and textures that a person added', () => {
    const plain = openingDoc();
    const own = update(plain, [artOf(plain).id], (object) => ({
      ...(object as ArtObject),
      slip: 3,
    }));
    expect(setFinish(own, 'none')).toBe(own);
    const grain = { ...(surfaces(setFinish(plain, 'rag'))[0] as TextureObject), id: 'texture' };
    const textured = { ...plain, objects: [...plain.objects, grain] };
    expect(finishOf(textured)).toBe('none');
    expect(surfaces(setFinish(setFinish(textured, 'riso'), 'none'))).toEqual([grain]);
  });

  it('is as coarse on a small sheet as on a large one', () => {
    const plain = openingDoc();
    const half = {
      ...plain,
      page: { ...plain.page, width: plain.page.width / 2, height: plain.page.height / 2 },
    };
    const [large, small] = [plain, half].map((doc) => surfaces(setFinish(doc, 'riso'))[0]);
    expect(small?.grain).toBeCloseTo((large?.grain ?? 0) / 2, 9);
  });
});
