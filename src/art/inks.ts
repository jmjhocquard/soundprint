import { FEATURES, type FeatureId } from './features.ts';
import type { InkIndex } from './geometry.ts';
import type { Passage } from './passage.ts';

/** What decides which ink a mark prints in. */
export type InkMode = 'one' | 'pitch' | 'level' | 'section' | 'time' | FeatureId;

export const MOST_STEPS = 16;

/** Which inks an artwork prints in, without saying what colours they are. */
export interface InkPlan {
  by: InkMode;
  /** How many inks there are, 1 to 16. */
  steps: number;
  /** The inks are steps of one gradient, so their order means something. */
  ramp: boolean;
}

/** What a family knows about a mark when it asks for an ink. */
export interface Mark {
  /** 0 to 1 through the passage. */
  time: number;
  /** 0 low to 1 high. */
  pitch: number;
  level: number;
  /** Only where a form has its own idea of what belongs together. */
  section?: number;
}

export interface Inks {
  readonly by: InkMode;
  readonly steps: number;
  readonly ramp: boolean;
  /** The ink of a mark. */
  of(mark: Mark): InkIndex;
  /** The same, but by one property, unless there is only one ink. */
  only(by: 'pitch' | 'level', mark: Mark): InkIndex;
  /** For marks that take inks in turn, so that neighbours differ. */
  turn(index: number): InkIndex;
}

/** Marks lie on grids, so some land exactly on a limit. Rounding may not decide for them. */
const HAIR = 1e-9;

/** The three inks of a 1.x sheet. */
export const threeInks = (by: InkMode): InkPlan => ({ by, steps: 3, ramp: false });

export function inksOf(plan: InkPlan, passage: Passage): Inks {
  const steps = Math.max(1, Math.min(MOST_STEPS, Math.round(plan.steps)));
  const { by } = plan;
  const ramp = plan.ramp && steps > 1;
  const single = by === 'one' || steps === 1;
  const sections = passage.sections();
  const last = steps - 1;
  const cut = (value: number) =>
    Math.max(0, Math.min(last, Math.floor((value + HAIR) * steps))) as InkIndex;

  const byPitch = (value: number): InkIndex => {
    if (ramp || steps !== 3) return cut(value);
    const pitch = value + HAIR;
    return pitch < 0.36 ? 0 : pitch < 0.66 ? 1 : 2;
  };
  const byLevel = (value: number): InkIndex => {
    if (ramp || steps !== 3) return cut(value);
    // The main ink takes the middle, where most marks are.
    return value > 0.68 ? 1 : value > 0.3 ? 0 : 2;
  };
  const bySection = (mark: Mark): InkIndex => {
    const section = mark.section ?? passage.sectionAt(mark.time, sections);
    if (!ramp) return (section % steps) as InkIndex;
    return Math.round(Math.min(1, section / Math.max(1, sections.length - 2)) * last) as InkIndex;
  };

  let of: (mark: Mark) => InkIndex;
  if (single) of = () => 0;
  else if (by === 'pitch') of = ({ pitch }) => byPitch(pitch);
  else if (by === 'level') of = ({ level }) => byLevel(level);
  else if (by === 'section') of = bySection;
  else if (by === 'time') of = ({ time }) => cut(time);
  else {
    const read = FEATURES[by].read(passage);
    of = ({ time }) => cut(read(time));
  }
  return {
    by,
    steps: single ? 1 : steps,
    ramp,
    of,
    only: (property, mark) =>
      single ? 0 : property === 'pitch' ? byPitch(mark.pitch) : byLevel(mark.level),
    turn: (index) => {
      if (single) return 0;
      if (!ramp) return (index % steps) as InkIndex;
      // Neighbouring steps of a gradient look alike, so take turns between its ends and middle.
      return Math.round(((index % 3) * last) / 2) as InkIndex;
    },
  };
}
