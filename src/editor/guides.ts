import { LIMITS } from '../doc/read.ts';
import type { Doc } from '../doc/types.ts';
import type { Axis } from './snap.ts';

/** Guides are known by their place in the list, which an edit never changes for the others. */

export const MOST_GUIDES = 200;

const listOf = (axis: Axis) => (axis === 'x' ? 'across' : 'down');
/** Adding zero turns -0 into 0, which would not survive being saved. */
const within = (at: number) => Math.min(LIMITS.length, Math.max(-LIMITS.length, at)) + 0;

export const guidesOf = (doc: Doc, axis: Axis): readonly number[] => doc.guides[listOf(axis)];

const withGuides = (doc: Doc, axis: Axis, guides: readonly number[]): Doc => ({
  ...doc,
  guides: { ...doc.guides, [listOf(axis)]: guides },
});

/** An upright guide for `x`, a level one for `y`. */
export function addGuide(doc: Doc, axis: Axis, at: number): Doc {
  const guides = guidesOf(doc, axis);
  return guides.length >= MOST_GUIDES ? doc : withGuides(doc, axis, [...guides, within(at)]);
}

export const moveGuide = (doc: Doc, axis: Axis, index: number, at: number): Doc =>
  withGuides(
    doc,
    axis,
    guidesOf(doc, axis).map((guide, i) => (i === index ? within(at) : guide)),
  );

export const dropGuide = (doc: Doc, axis: Axis, index: number): Doc =>
  withGuides(
    doc,
    axis,
    guidesOf(doc, axis).filter((_, i) => i !== index),
  );
