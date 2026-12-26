import { type FamilyId, familyOf } from '../art/families.ts';
import type { FeatureId } from '../art/features.ts';
import { type InkMode, MOST_STEPS } from '../art/inks.ts';
import { isMarkTarget } from '../art/marks.ts';
import type { Reading } from '../art/passage.ts';
import { type ParamSpec, type Params, settingOf } from '../art/types.ts';
import { varied } from '../art/vary.ts';
import { resolveColour, toOklab } from '../doc/colour.ts';
import type { ArtColours, ArtObject, Colour, Palette, Stop } from '../doc/types.ts';
import { startOf } from './make.ts';

/** What a person does to an artwork. Each takes the object as it is seen. */

/** The settings that a form has a use for. */
export const paramsOf = (family: FamilyId, form: string): readonly ParamSpec[] =>
  familyOf(family).params.filter(({ forms }) => forms?.includes(form) ?? true);

/** Numbers that were typed or dragged may differ in their last digits. */
const alike = (a: number | undefined, b: number | undefined) =>
  a !== undefined && b !== undefined && Math.abs(a - b) < 1e-9;

/**
 * Another form of the same family. What a person has set stays. What they left
 * alone goes to where the new form looks well.
 */
export function setForm(object: ArtObject, form: string): ArtObject {
  const { family } = object;
  if (form === object.form || !familyOf(family).forms.some(({ id }) => id === form)) return object;
  const [before, after] = [startOf(family, object.form), startOf(family, form)];
  const params: Params = Object.fromEntries(
    Object.entries(after.params).map(([id, start]) => {
      const now = object.params[id];
      return [id, now === undefined || alike(now, before.params[id]) ? start : now];
    }),
  );
  const keep = (key: keyof Reading) =>
    alike(object.reading[key], before.reading[key]) ? after.reading[key] : object.reading[key];
  const reading = { floor: keep('floor'), contrast: keep('contrast') } as Partial<Reading>;
  return setReading({ ...object, form, params }, reading);
}

/** Another family. Its settings mean other things, so they all start afresh. */
export function setFamily(object: ArtObject, family: FamilyId, wish?: string): ArtObject {
  const { forms, params: specs } = familyOf(family);
  const form = (forms.find(({ id }) => id === wish) ?? forms[0])?.id as string;
  if (family === object.family) return wish ? setForm(object, form) : object;
  const known = (id: string) => specs.some((spec) => spec.id === id);
  const { params, reading } = startOf(family, form);
  const { held, ...rest } = object;
  const still = held?.filter(known) ?? [];
  return {
    ...rest,
    ...{ family, form, params, reading },
    mappings: object.mappings.filter(({ to }) => isMarkTarget(to) || known(to)),
    ...(still.length > 0 && { held: still }),
  };
}

export const setParam = (object: ArtObject, id: string, value: number): ArtObject => ({
  ...object,
  params: { ...object.params, [id]: value },
});

export function setReading(object: ArtObject, part: Partial<Reading>): ArtObject {
  const { even = 0, ...reading } = { ...object.reading, ...part };
  // Nothing evened out is how every sheet was before it could be set.
  return { ...object, reading: { ...reading, ...(even > 0 && { even }) } };
}

/** Every setting of the form back to where it started. */
export function resetForm(object: ArtObject): ArtObject {
  const { params, reading } = startOf(object.family, object.form);
  return { ...object, params, reading };
}

/** How the sound is read, back to where the form starts. */
export function resetReading(object: ArtObject): ArtObject {
  return { ...object, reading: startOf(object.family, object.form).reading };
}

/** What a setting follows in the sound, if it does. The number it was set to counts for nothing then. */
export const followed = ({ mappings }: Pick<ArtObject, 'mappings'>, id: string) =>
  mappings.find(({ to, off }) => to === id && !off)?.from;

/** Which of these settings are not where the form starts. */
export function movedIn(object: ArtObject, specs: readonly ParamSpec[]): readonly ParamSpec[] {
  const { params } = startOf(object.family, object.form);
  return specs.filter(
    (spec) =>
      !followed(object, spec.id) && !alike(settingOf(object.params, spec), settingOf(params, spec)),
  );
}

/** Only these settings back to where the form starts. */
export function resetParams(object: ArtObject, specs: readonly ParamSpec[]): ArtObject {
  const { params } = startOf(object.family, object.form);
  const back = Object.fromEntries(
    movedIn(object, specs).map((spec) => [spec.id, settingOf(params, spec)]),
  );
  return { ...object, params: { ...object.params, ...back } };
}

/** A number that has not been used here, so every press gives another drawing. */
export const nextSeed = (seed: number): number =>
  (Math.imul(seed ^ 0x5bd1e995, 0x9e3779b1) + 0x6d2b79f5) >>> 0;

/** A setting that the person wants to stay when the others move, or no longer. */
export function setHold(object: ArtObject, param: string, on: boolean): ArtObject {
  const { held = [], ...rest } = object;
  const next = held.filter((id) => id !== param);
  if (on) next.push(param);
  return next.length > 0 ? { ...rest, held: next } : rest;
}

/** Every setting moved a little, but those that stay. The same number moves them the same way. */
export function varyParams(object: ArtObject, turn: number): ArtObject {
  const { family, form, params, held = [] } = object;
  const kept = Object.fromEntries(
    held.flatMap((id) => (params[id] === undefined ? [] : [[id, params[id]]])),
  );
  return { ...object, params: { ...varied(params, familyOf(family).params, form, turn), ...kept } };
}

/** Another one like it. The seed counts the presses, so the way there can be gone again. */
export function vary(object: ArtObject): ArtObject {
  const seed = nextSeed(object.seed);
  return { ...varyParams(object, seed), seed };
}

/** The choices for `by` that have a name of their own. The others are measurements. */
export const INK_RULES: readonly { id: Exclude<InkMode, FeatureId>; name: string; hint: string }[] =
  [
    { id: 'one', name: 'Nothing', hint: 'Everything prints in the first colour.' },
    { id: 'pitch', name: 'Pitch', hint: 'From low to high.' },
    { id: 'level', name: 'Level', hint: 'Quiet, medium and loud.' },
    { id: 'section', name: 'Section', hint: 'Another colour where the music changes.' },
    { id: 'time', name: 'Time', hint: 'From the start to the end.' },
  ];

const inksIn = ({ inks }: Palette): Colour[] => inks.map((_, i) => `ink${i + 1}`);

export const MOST_COLOURS = MOST_STEPS;

/** From colours to a gradient through the same colours, and back to the ends and steps of it. */
export function setColourKind(
  colours: ArtColours,
  kind: ArtColours['kind'],
  palette: Palette,
): ArtColours {
  if (kind === colours.kind) return colours;
  if (colours.kind === 'ramp') {
    const own = [...colours.stops].sort((a, b) => a.at - b.at).map(({ colour }) => colour);
    return { kind: 'inks', colours: own.slice(0, MOST_COLOURS) };
  }
  const own = [...new Set(colours.colours)];
  if (own.length < 2) own.push(...inksIn(palette).filter((ink) => !own.includes(ink)));
  // A palette of one ink can still fade into something.
  if (own.length < 2) own.push('paper');
  const light = (colour: Colour) => toOklab(resolveColour(colour, palette).hex)[0];
  const chosen = own.slice(0, 4).sort((a, b) => light(a) - light(b));
  const stops: Stop[] = chosen.map((colour, i) => ({ at: i / (chosen.length - 1), colour }));
  return { kind: 'ramp', stops, steps: 8 };
}

export function addColour(colours: ArtColours, palette: Palette): ArtColours {
  if (colours.kind !== 'inks' || colours.colours.length >= MOST_COLOURS) return colours;
  const free = inksIn(palette).find((ink) => !colours.colours.includes(ink));
  return { kind: 'inks', colours: [...colours.colours, free ?? 'ink1'] };
}

export const setColour = (colours: ArtColours, index: number, colour: Colour): ArtColours =>
  colours.kind === 'inks'
    ? { kind: 'inks', colours: colours.colours.map((old, i) => (i === index ? colour : old)) }
    : colours;

export const dropColour = (colours: ArtColours, index: number): ArtColours =>
  colours.kind === 'inks' && colours.colours.length > 1
    ? { kind: 'inks', colours: colours.colours.filter((_, i) => i !== index) }
    : colours;
