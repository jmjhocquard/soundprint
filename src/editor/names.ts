import { familyOf } from '../art/families.ts';
import type { Doc, DocObject, TextObject } from '../doc/types.ts';
import type { Evaluated } from '../scene/evaluate.ts';
import { wordsOf } from './words.ts';

const SHAPES = {
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  line: 'Line',
  polygon: 'Polygon',
  star: 'Star',
  arc: 'Arc',
  path: 'Shape',
} as const;

const TEXTURES = {
  paper: 'Paper grain',
  grain: 'Film grain',
  fibres: 'Fibres',
  speckle: 'Speckle',
  copy: 'Photocopy',
  screen: 'Print screen',
} as const;

/** What the list of layers and the menus call an object that nobody has named. */
export function nameOf(doc: Doc, { blocks }: Evaluated, object: DocObject): string {
  if (object.name) return object.name;
  switch (object.kind) {
    case 'art': {
      const { name, forms } = familyOf(object.family);
      const form = forms.find(({ id }) => id === object.form)?.name;
      return form && form !== name ? `${name}, ${form.toLowerCase()}` : name;
    }
    case 'text':
      return printed(blocks.get(object.id)?.lines) || empty(doc, object);
    case 'shape':
      return SHAPES[object.shape];
    case 'image':
      return 'Picture';
    case 'texture':
      return TEXTURES[object.texture];
    case 'group':
      return object.masked ? 'Clipped group' : 'Group';
  }
}

const printed = (lines: readonly { text: string }[] | undefined): string =>
  (lines ?? [])
    .map(({ text }) => text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

/** A text can print nothing, when its detail has not been filled in. */
function empty(doc: Doc, { id, text }: TextObject): string {
  const field = wordsOf(doc, id)?.field;
  return field ? `Empty ${field}` : text.replace(/\s+/g, ' ').trim() || 'Empty text';
}
