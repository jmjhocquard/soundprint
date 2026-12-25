import type {
  ArtObject,
  Blend,
  Colour,
  Doc,
  DocObject,
  TextureKind,
  TextureObject,
} from '../doc/types.ts';
import { newTexture } from './make.ts';
import { namer, update, walk } from './tree.ts';

/**
 * How the sheet looks printed. A finish is made of layers like any others, so
 * each can be hidden, changed or thrown away by itself. It is a look, not a
 * model of a press.
 */
export interface Finish {
  id: string;
  name: string;
  hint: string;
  /** How far the inks of artworks are apart, in thousandths of the short side. */
  slip: number;
  surfaces: readonly Surface[];
}

interface Surface {
  name: string;
  texture: TextureKind;
  /** In thousandths of the short side, so that it is as coarse on a sleeve as on a poster. */
  grain: number;
  amount: number;
  colour: Colour;
  blend?: Blend;
}

export const FINISHES: readonly Finish[] = [
  {
    ...{ id: 'riso', name: 'Risograph', slip: 2.2 },
    hint: 'Inks a little out of place, with a grain where the drum did not cover.',
    surfaces: [
      { name: 'Drum grain', texture: 'grain', grain: 1.6, amount: 0.42, colour: 'paper' },
      { name: 'Ink dust', texture: 'grain', grain: 2.4, amount: 0.04, colour: 'ink1' },
    ],
  },
  {
    ...{ id: 'screen', name: 'Screen print', slip: 1.1 },
    hint: 'Flat, heavy ink with pinholes and the weave of the mesh.',
    surfaces: [
      { name: 'Mesh', texture: 'screen', grain: 2.6, amount: 0.12, colour: 'paper' },
      { name: 'Pinholes', texture: 'speckle', grain: 1.8, amount: 0.14, colour: 'paper' },
    ],
  },
  {
    ...{ id: 'copy', name: 'Photocopy', slip: 0 },
    hint: 'Worn toner, streaks and dust, as after the fifth copy.',
    surfaces: [
      { name: 'Worn toner', texture: 'copy', grain: 2, amount: 0.36, colour: 'paper' },
      { name: 'Dust', texture: 'speckle', grain: 1.6, amount: 0.09, colour: 'ink1' },
    ],
  },
  {
    ...{ id: 'newsprint', name: 'Newsprint', slip: 1.4 },
    hint: 'Soft grey stock with fibres that take the ink unevenly.',
    surfaces: [
      { name: 'Pulp', texture: 'fibres', grain: 2.4, amount: 0.16, colour: 'ink1' },
      {
        name: 'Stock',
        texture: 'paper',
        grain: 3,
        amount: 0.3,
        colour: '#5a4a32',
        blend: 'multiply',
      },
      { name: 'Dry ink', texture: 'grain', grain: 2, amount: 0.2, colour: 'paper' },
    ],
  },
  {
    ...{ id: 'rag', name: 'Rag paper', slip: 0 },
    hint: 'A quiet tooth under everything, as on a gallery print.',
    surfaces: [
      {
        name: 'Tooth',
        texture: 'paper',
        grain: 3.4,
        amount: 0.22,
        colour: '#201a14',
        blend: 'multiply',
      },
    ],
  },
];

/** Whether an object is one of the layers of a print finish. */
export const isFinish = (object: { kind: string; id: string }): object is TextureObject =>
  object.kind === 'texture' && /^finish(-\d+)?$/.test(object.id);

const partsOf = (doc: Doc): TextureObject[] =>
  [...walk(doc.objects)].flatMap(({ object }) => (isFinish(object) ? [object] : []));

/** The finish a sheet has, `none`, or null when a person has changed it into one of their own. */
export function finishOf(doc: Doc): string | null {
  const parts = partsOf(doc).map(({ texture, name }) => `${texture} ${name}`);
  if (parts.length === 0) return 'none';
  const known = FINISHES.find(
    ({ surfaces }) =>
      surfaces.length === parts.length &&
      surfaces.every(({ texture, name }) => parts.includes(`${texture} ${name}`)),
  );
  return known?.id ?? null;
}

/** Prints the sheet in another way. What an earlier finish put there goes. */
export function setFinish(doc: Doc, id: string): Doc {
  const now = finishOf(doc);
  if (now === id) return doc;
  const finish = FINISHES.find((one) => one.id === id);
  const old = new Set(partsOf(doc).map((part) => part.id));
  const short = Math.min(doc.page.width, doc.page.height);
  const arts = [...walk(doc.objects)].flatMap(({ object }) =>
    object.kind === 'art' ? [object.id] : [],
  );
  const cleaned = update({ ...doc, objects: without(doc.objects, old) }, arts, (object) => {
    const { slip, ...rest } = object as ArtObject;
    // Without a finish a slip is what a person set, so it stays.
    if (!finish) return now === 'none' ? object : rest;
    return finish.slip ? { ...rest, slip: (finish.slip * short) / 1000 } : rest;
  });
  if (!finish) return cleaned;
  let next = cleaned;
  for (const { name, texture, grain, amount, colour, blend } of finish.surfaces) {
    const surface: TextureObject = {
      ...newTexture(next),
      ...{ id: namer(next)('finish'), name, texture, amount, colour },
      grain: (grain * short) / 1000,
      seed: next.objects.length,
      // A surface over everything would otherwise catch every click.
      locked: true,
      ...(blend && { blend }),
    };
    next = { ...next, objects: [...next.objects, surface] };
  }
  return next;
}

const without = (objects: Doc['objects'], ids: ReadonlySet<string>): Doc['objects'] =>
  objects.flatMap((object): readonly DocObject[] => {
    if (ids.has(object.id)) return [];
    return object.kind === 'group'
      ? [{ ...object, children: without(object.children, ids) }]
      : [object];
  });
