import type { Box, InkIndex, Layer } from './geometry.ts';
import type { Inks, Mark } from './inks.ts';
import type { MarkTarget } from './marks.ts';
import type { Passage, Reading } from './passage.ts';

/** The choices of 1.x for which ink a mark prints in. */
export const INK_MODES = [
  { id: 'one', name: 'One ink', hint: 'Everything prints in the main ink.' },
  { id: 'pitch', name: 'Pitch', hint: 'Lows, middles and highs each get an ink.' },
  { id: 'level', name: 'Level', hint: 'Quiet, medium and loud each get an ink.' },
  { id: 'section', name: 'Section', hint: 'The ink changes where the music changes.' },
] as const;
export type ClassicInkMode = (typeof INK_MODES)[number]['id'];

export type Params = Readonly<Record<string, number>>;

export interface ParamSpec {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  /** Shown after the number. */
  unit?: '%' | '°';
  hint: string;
  /** Limits the control to some forms. */
  forms?: readonly string[];
  /** How far a variation may move it, as a share of its range. Default 0.14. */
  vary?: number;
  /** The forms that ask `dial` for it, so that sound can steer it. `true` for all. */
  live?: true | readonly string[];
  /** Separate choices instead of an amount, named from `min` on. Variations leave them alone. */
  names?: readonly string[];
  /** What it was before it could be set. Older sheets do not name it, and stay as they are. */
  absent?: number;
}

export interface FormSpec {
  id: string;
  name: string;
  hint: string;
  /**
   * How it goes with the sound in motion. Left out, each mark comes and goes by
   * itself. Drawings whose marks are long or belong together change with the
   * levels they show instead, and take their order from `Passage.whole`.
   */
  moves?: 'levels';
  /** What sound can change about its finished marks. */
  marks?: readonly MarkTarget[];
  /** Settings that show the form well with most sounds. New artwork starts from them. */
  start?: { params: Params; reading: Reading };
}

export interface ArtInput {
  passage: Passage;
  box: Box;
  form: string;
  params: Params;
  inks: Inks;
  /** The ink of a mark, from what is known about it. */
  ink(mark: Mark): InkIndex;
  /** A parameter where the sound may steer it. Only for those marked `live`. */
  dial(id: string, time: number): number;
  reading: Reading;
  /** Drives every random choice, together with the sound. */
  seed: number;
  /** Line weights and the smallest gaps are given in this. A page is about 1000 of them wide. */
  unit: number;
  /** Where the frame was on a 1.x sheet, in shares of its own short side. */
  offset?: { x: number; y: number } | undefined;
}

export interface Family {
  id: string;
  name: string;
  /** One sentence: what of the sound becomes what on the sheet. */
  hint: string;
  forms: readonly FormSpec[];
  params: readonly ParamSpec[];
  draw(input: ArtInput): Layer[];
}

/** A setting as it is, also on a sheet that is older than the setting. */
export const settingOf = (params: Params, { id, min, absent }: ParamSpec): number =>
  params[id] ?? absent ?? min;

/** Whether a form reads a parameter through `dial`. */
export const isLive = ({ live, forms }: ParamSpec, form: string): boolean =>
  (live === true || (live?.includes(form) ?? false)) && (forms?.includes(form) ?? true);

/** Reads a number parameter. A missing one is a mistake in a preset. */
export function reader(params: Params) {
  return (id: string): number => {
    const value = params[id];
    if (value === undefined) throw new RangeError(`Missing parameter: ${id}`);
    return value;
  };
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const ease = (value: number) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
