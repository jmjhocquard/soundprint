import { familyOf } from '../../../src/art/families.ts';
import { varied } from '../../../src/art/vary.ts';
import { FORMATS, type FormatId, one, type Settings } from '../../../src/v1/options.ts';
import { presetOf } from '../../../src/v1/settings.ts';

/*
 * What version 1 did with its settings and version 2 only has to understand.
 */

/** The longest side of every sheet, in sheet units. */
export const LONGEST = 3000;

export function sheetSize(format: FormatId, landscape: boolean) {
  const { ratio } = one(FORMATS, format);
  const short = LONGEST / ratio;
  return landscape ? { width: LONGEST, height: short } : { width: short, height: LONGEST };
}

/**
 * One numbered variation of the current preset. The same preset and number
 * always give the same parameters, so a number is worth writing down.
 */
export function applyVariation(settings: Settings, seed: number): Settings {
  const { look } = presetOf(settings.preset);
  return {
    ...settings,
    form: look.form,
    seed,
    params: varied(look.params, familyOf(look.family).params, look.form, seed),
  };
}

/** Settings as text for a link. The sound is not in it and cannot be. */
export function encodeSettings(settings: Settings): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, ...settings }));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
