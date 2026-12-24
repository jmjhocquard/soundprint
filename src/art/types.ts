import type { Box, InkIndex, Layer } from './geometry.ts';
import type { Passage, Reading } from './passage.ts';

/** What decides which ink a mark prints in. */
export const INK_MODES = [
  { id: 'one', name: 'One ink', hint: 'Everything prints in the main ink.' },
  { id: 'pitch', name: 'Pitch', hint: 'Lows, middles and highs each get an ink.' },
  { id: 'level', name: 'Level', hint: 'Quiet, medium and loud each get an ink.' },
  { id: 'section', name: 'Section', hint: 'The ink changes where the music changes.' },
] as const;
export type InkMode = (typeof INK_MODES)[number]['id'];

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
}

export interface FormSpec {
  id: string;
  name: string;
  hint: string;
}

export interface ArtInput {
  passage: Passage;
  box: Box;
  form: string;
  params: Params;
  inks: InkMode;
  reading: Reading;
  /** Drives every random choice, together with the sound. */
  seed: number;
  /** One thousandth of the shorter side of the sheet. Line weights are given in this. */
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

/** Reads a number parameter. A missing one is a mistake in a preset. */
export function reader(params: Params) {
  return (id: string): number => {
    const value = params[id];
    if (value === undefined) throw new RangeError(`Missing parameter: ${id}`);
    return value;
  };
}

/** Picks an ink from what is known about a mark. */
export function inkFor(
  mode: InkMode,
  mark: { pitch: number; level: number; section: number },
): InkIndex {
  // Marks lie on grids, so some land exactly on a limit. Rounding may not decide for them.
  const pitch = mark.pitch + 1e-9;
  if (mode === 'pitch') return pitch < 0.36 ? 0 : pitch < 0.66 ? 1 : 2;
  if (mode === 'level') return mark.level > 0.68 ? 1 : mark.level > 0.3 ? 0 : 2;
  if (mode === 'section') return (mark.section % 3) as InkIndex;
  return 0;
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const ease = (value: number) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
