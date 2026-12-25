import { FAMILIES, familyOf } from '../art/families.ts';
import { INK_MODES, type ParamSpec, type Params } from '../art/types.ts';
import { createRandom } from '../audio/random.ts';
import {
  CASES,
  type Colours,
  FORMATS,
  LINE_MAX,
  one,
  PALETTES,
  type Settings,
  TEMPLATES,
  TITLE_MAX,
  VOICES,
} from '../sheet/options.ts';
import { PRESETS, type Preset } from '../sheet/presets.ts';

export const SEED_MAX = 9999;

export function presetOf(id: string): Preset {
  return one(PRESETS, id);
}

export function openingSettings(
  words: Pick<Settings, 'title' | 'artist' | 'note'>,
  preset: string,
): Settings {
  return {
    ...presetOf(preset).look,
    ...words,
    preset,
    seed: 0,
    colours: null,
    format: 'fourfive',
    landscape: false,
    facts: true,
    range: { from: 0, to: 1 },
  };
}

/** Parts of a look that stay put when another preset is chosen. */
export interface Holds {
  colour: boolean;
  type: boolean;
}

export function applyPreset(settings: Settings, id: string, holds: Holds): Settings {
  const { look } = presetOf(id);
  const next: Settings = { ...settings, ...look, preset: id, seed: 0 };
  if (holds.colour) {
    next.palette = settings.palette;
    next.overprint = settings.overprint;
  } else next.colours = null;
  if (holds.type) {
    next.voice = settings.voice;
    next.titleCase = settings.titleCase;
    next.titleSize = settings.titleSize;
    next.template = settings.template;
  }
  return next;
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

/** The settings of a form, moved a little. The same number always moves them the same way. */
export function varied(
  params: Params,
  specs: readonly ParamSpec[],
  form: string,
  seed: number,
): Params {
  if (seed === 0) return params;
  const random = createRandom(Math.imul(seed, 0x5bd1e995));
  const out: Record<string, number> = { ...params };
  for (const spec of specs) {
    // Two draws make small moves likelier than large ones.
    const pull = random() + random() - 1;
    if (spec.forms && !spec.forms.includes(form)) continue;
    const from = params[spec.id] as number;
    const reach = (spec.max - spec.min) * (spec.vary ?? 0.14) * 1.6;
    // Counts and weights move in proportion: four figures may become five, never ten.
    out[spec.id] = snap(spec, from + pull * (spec.unit ? reach : Math.min(reach, from * 0.35)));
  }
  return out;
}

export function snap({ min, max, step }: Pick<ParamSpec, 'min' | 'max' | 'step'>, value: number) {
  const stepped = min + Math.round((value - min) / step) * step;
  return Number(Math.min(max, Math.max(min, stepped)).toFixed(3));
}

/** Settings as text for a link. The sound is not in it and cannot be. */
export function encodeSettings(settings: Settings): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, ...settings }));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/**
 * Reads settings from a link. Links come from anywhere, so every field is
 * checked against what the app itself could have written. Null if anything is off.
 */
export function decodeSettings(text: string): Settings | null {
  try {
    if (text.length > 6000) return null;
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return readSettings(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

function readSettings(raw: unknown): Settings {
  const data = record(raw);
  if (data.v !== 1) throw new TypeError('Unknown version.');
  const family = pick(FAMILIES, data.family);
  const form = pick(family.forms, data.form);
  const given = record(data.params);
  const range = record(data.range);
  const from = number(range.from, 0, 1);
  const to = number(range.to, 0, 1);
  if (to - from < 0.005) throw new TypeError('Empty passage.');
  const preset = pick(PRESETS, data.preset);
  if (preset.look.family !== family.id) throw new TypeError('Preset of another family.');
  return {
    preset: preset.id,
    family: family.id as Settings['family'],
    form: form.id,
    params: Object.fromEntries(
      family.params.map((spec) => [
        spec.id,
        snap(spec, number(given[spec.id], spec.min, spec.max)),
      ]),
    ),
    inks: pick(INK_MODES, data.inks).id,
    reading: {
      floor: number(record(data.reading).floor, 0, 0.9),
      contrast: number(record(data.reading).contrast, 0.2, 4),
    },
    seed: Math.round(number(data.seed, 0, SEED_MAX)),
    palette: pick(PALETTES, data.palette).id,
    colours: data.colours === null ? null : colours(data.colours),
    overprint: data.overprint === true,
    template: pick(TEMPLATES, data.template).id,
    voice: pick(VOICES, data.voice).id,
    titleCase: pick(CASES, data.titleCase).id,
    titleSize: number(data.titleSize, 30, 100),
    format: pick(FORMATS, data.format).id,
    landscape: data.landscape === true,
    title: string(data.title, TITLE_MAX),
    artist: string(data.artist, LINE_MAX),
    note: string(data.note, LINE_MAX),
    facts: data.facts === true,
    range: { from, to },
  };
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new TypeError('Not an object.');
  return value as Record<string, unknown>;
}
function number(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('Not a number.');
  return Math.min(max, Math.max(min, value));
}
function string(value: unknown, max: number): string {
  if (typeof value !== 'string') throw new TypeError('Not text.');
  return value.slice(0, max);
}
function pick<T extends { id: string }>(options: readonly T[], id: unknown): T {
  const found = options.find((option) => option.id === id);
  if (!found) throw new TypeError('Unknown option.');
  return found;
}
export const isHex = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
function colours(value: unknown): Colours {
  const { paper, inks } = record(value);
  if (!isHex(paper) || !Array.isArray(inks) || inks.length !== 3 || !inks.every(isHex)) {
    throw new TypeError('Not colours.');
  }
  return { paper, inks: inks as unknown as Colours['inks'] };
}
