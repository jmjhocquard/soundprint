import { contrast, resolveColour } from '../doc/colour.ts';
import { boundsOf } from '../doc/page.ts';
import type { Doc, Leaf } from '../doc/types.ts';
import type { Evaluated } from '../scene/evaluate.ts';
import { adjust } from './adjust.ts';
import { LEAST_CONTRAST, readable } from './palettes.ts';
import { type Words, wordsOn } from './tidy.ts';

/** 18 points in millimetres. From there on letters are large, and less contrast will do. */
const LARGE = 6.35;
/** Below these, words get lost in the paper. Quiet captions stay above them. */
const LOST = { small: 2.5, large: 1.6 };

/** Something else than plain paper may lie under these words, so their colour alone says nothing. */
function isCovered({ edges }: Words, leaves: readonly Leaf[]): boolean {
  return leaves.some((leaf) => {
    if (leaf.kind === 'text' || leaf.kind === 'texture' || leaf.hidden) return false;
    const { x, y } = leaf.place;
    const { width, height } = boundsOf(leaf.place);
    return (
      edges.left < x + width / 2 &&
      edges.right > x - width / 2 &&
      edges.top < y + height / 2 &&
      edges.bottom > y - height / 2
    );
  });
}

/** Words on plain paper whose colour is so near to it that they are hard to read. */
export function faintWords(doc: Doc, shown: Evaluated): string[] {
  const { ground, palette } = doc;
  if (typeof ground !== 'string' || ground === 'none') return [];
  const paper = resolveColour(ground, palette).hex;
  const leaves = [...shown.objects.values()];
  return wordsOn(doc, shown).flatMap((words) => {
    const leaf = shown.objects.get(words.id);
    if (leaf?.kind !== 'text' || typeof leaf.fill !== 'string') return [];
    // An outline carries the letters, whatever is inside.
    if (leaf.fill === 'none' || (leaf.stroke !== 'none' && leaf.strokeWidth > 0)) return [];
    const least = words.size >= LARGE ? LOST.large : LOST.small;
    if (contrast(resolveColour(leaf.fill, palette).hex, paper) >= least) return [];
    return isCovered(words, leaves) ? [] : [words.id];
  });
}

/** Sets faint words in the first ink of the palette, or in a darker or lighter cousin of it. */
export function clearWords(doc: Doc, shown: Evaluated): Doc {
  const { ground, palette } = doc;
  if (typeof ground !== 'string') return doc;
  const paper = resolveColour(ground, palette).hex;
  const main = resolveColour('ink1', palette).hex;
  const fill = contrast(main, paper) >= LEAST_CONTRAST ? 'ink1' : readable(main, paper);
  return adjust(doc, shown, faintWords(doc, shown), (leaf) =>
    leaf.kind === 'text' ? { ...leaf, fill } : leaf,
  );
}
