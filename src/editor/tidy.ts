import { boundsOf, type Placement } from '../doc/page.ts';
import type { Doc, DocObject, TextObject } from '../doc/types.ts';
import type { Evaluated } from '../scene/evaluate.ts';
import { matrixOf } from '../scene/matrix.ts';
import type { TextBlock } from '../text/layout.ts';
import { move } from './actions.ts';
import type { Edges } from './geometry.ts';

/**
 * Words that ran into each other or off the sheet, most often by accident.
 * Nothing is changed unless a person asks for it: both can be meant.
 */
export type Problem =
  /** Part of it is outside the sheet, or outside the safe area if there is one. */
  | { kind: 'edge'; ids: readonly [string] }
  /** Two texts are printed over each other. */
  | { kind: 'over'; ids: readonly [string, string] };

interface Words {
  id: string;
  edges: Edges;
  size: number;
  auto: boolean;
}

/** Letters reach a little further than their box, and a hair of overlap is none. */
const SLACK = 0.12;
const CAPITALS = 0.72;

/** Where the lines of a text are, which can be much less than its box. */
function edgesOfWords(place: Placement, { lines, size, depth }: TextBlock): Edges {
  const left = Math.min(...lines.map(({ x }) => x));
  const right = Math.max(...lines.map(({ x, width }) => x + width));
  const top = (lines[0]?.y ?? 0) - size * CAPITALS;
  const bottom = (lines.at(-1)?.y ?? 0) + depth;
  const [a, b, c, d] = matrixOf(place);
  const [dx, dy] = [(left + right - place.width) / 2, (top + bottom - place.height) / 2];
  const [x, y] = [place.x + a * dx + c * dy, place.y + b * dx + d * dy];
  const { width, height } = boundsOf({ ...place, width: right - left, height: bottom - top });
  return { left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2 };
}

function wordsOn(doc: Doc, { objects, blocks }: Evaluated): Words[] {
  const seen = (list: readonly DocObject[]): Words[] =>
    list.flatMap((object) => {
      if (object.hidden || object.locked) return [];
      if (object.kind === 'group') return seen(object.children);
      const { id, auto } = object;
      const leaf = objects.get(id);
      const block = blocks.get(id);
      if (leaf?.kind !== 'text' || leaf.hidden || !block?.lines.length) return [];
      // Around a curve the box says nothing about where the letters are, nor does it at a slant.
      if (leaf.curve || !isUpright(leaf)) return [];
      const edges = edgesOfWords(leaf.place, block);
      return [{ id, edges, size: block.size, auto: auto === true }];
    });
  return seen(doc.objects);
}

const isUpright = ({ place }: TextObject) => Math.abs(place.turn % 90) < 0.01;

function overlap(a: Words, b: Words): boolean {
  const slack = Math.min(a.size, b.size) * SLACK;
  const [one, two] = [a.edges, b.edges];
  return (
    Math.min(one.right, two.right) - Math.max(one.left, two.left) > slack &&
    Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top) > slack
  );
}

/** How far a text has to go to be on the sheet as a whole. */
function backOn({ edges, size }: Words, { page }: Doc): { dx: number; dy: number } {
  const slack = page.safe > 0 ? 1e-6 : size * SLACK;
  const along = (low: number, high: number, length: number) => {
    const [least, most] = [page.safe, length - page.safe];
    if (low >= least - slack && high <= most + slack) return 0;
    // One that is too long starts at the near edge.
    if (low < least || high - low > most - least) return least - low;
    return most - high;
  };
  return {
    dx: along(edges.left, edges.right, page.width),
    dy: along(edges.top, edges.bottom, page.height),
  };
}

export function problemsOf(doc: Doc, shown: Evaluated): Problem[] {
  const words = wordsOn(doc, shown);
  const found: Problem[] = [];
  words.forEach((one, i) => {
    const { dx, dy } = backOn(one, doc);
    if (dx || dy) found.push({ kind: 'edge', ids: [one.id] });
    for (const two of words.slice(i + 1)) {
      if (overlap(one, two)) found.push({ kind: 'over', ids: [one.id, two.id] });
    }
  });
  return found;
}

const shifted = (words: Words, dx: number, dy: number): Words => {
  const { left, top, right, bottom } = words.edges;
  return {
    ...words,
    edges: { left: left + dx, top: top + dy, right: right + dx, bottom: bottom + dy },
  };
};

/** Moves words back onto the sheet and away from each other, each as little as will do. */
export function tidy(doc: Doc, shown: Evaluated): Doc {
  const before = wordsOn(doc, shown);
  const words = before.map((one) => {
    const { dx, dy } = backOn(one, doc);
    return shifted(one, dx, dy);
  });
  // A text that made room can stand in the way of another, so it takes a few rounds.
  for (let round = 0; round < 4; round++) {
    let moved = false;
    for (let i = 0; i < words.length; i++) {
      for (let j = i + 1; j < words.length; j++) {
        const [one, two] = [words[i] as Words, words[j] as Words];
        if (!overlap(one, two)) continue;
        // What a person placed gives way to the layout, and small words to large ones.
        const second = one.auto === two.auto ? two.size <= one.size : one.auto;
        const [stays, goes, at] = second ? [one, two, j] : [two, one, i];
        const better = asideOf(
          goes,
          stays,
          words.filter((_, k) => k !== i && k !== j),
          doc,
        );
        if (!better) continue;
        words[at] = better;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return words.reduce((next, { id, edges }, i) => {
    const was = (before[i] as Words).edges;
    return move(next, shown, [id], edges.left - was.left, edges.top - was.top);
  }, doc);
}

/** The nearest place beside another text that is on the sheet, and free if there is such a one. */
function asideOf(goes: Words, stays: Words, others: readonly Words[], doc: Doc): Words | null {
  const gap = Math.min(goes.size, stays.size) * 0.5;
  const [a, b] = [goes.edges, stays.edges];
  const ways = [
    [0, b.bottom + gap - a.top],
    [0, b.top - gap - a.bottom],
    [b.right + gap - a.left, 0],
    [b.left - gap - a.right, 0],
  ] as const;
  const places = ways
    .map(([dx, dy]) => ({ far: Math.abs(dx + dy), at: shifted(goes, dx, dy) }))
    .filter(({ at }) => {
      const { dx, dy } = backOn(at, doc);
      return dx === 0 && dy === 0;
    })
    .sort((one, two) => one.far - two.far);
  const free = places.find(({ at }) => !others.some((other) => overlap(at, other)));
  return (free ?? places[0])?.at ?? null;
}
