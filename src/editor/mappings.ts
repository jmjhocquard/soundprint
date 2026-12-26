import { type FamilyId, familyOf } from '../art/families.ts';
import { FEATURES, type FeatureId } from '../art/features.ts';
import { type Combine, type Mapping, newMapping } from '../art/mapping.ts';
import { isMarkTarget, MARK_TARGETS, type MarkTarget } from '../art/marks.ts';
import { isLive } from '../art/types.ts';
import type { ArtObject } from '../doc/types.ts';
import { paramsOf } from './artwork.ts';

/** Something about an artwork that the sound can steer. */
export interface Target {
  id: string;
  name: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  /** A setting of the form, or something done to its finished marks. */
  kind: 'setting' | 'mark';
}

/** What of a form can follow the sound: its own settings first, then its marks. */
export function targetsOf(family: FamilyId, form: string): Target[] {
  const settings = paramsOf(family, form).filter((spec) => isLive(spec, form));
  const marks = familyOf(family).forms.find(({ id }) => id === form)?.marks ?? [];
  const names = new Set(settings.map(({ label }) => label));
  return [
    ...settings.map(({ id, label: name, hint, min, max, step, unit = '' }) => ({
      ...{ id, name, hint, min, max, step, unit },
      kind: 'setting' as const,
    })),
    ...marks.map((id) => {
      const { name, hint, min, max, unit } = MARK_TARGETS[id];
      // Some forms have a setting that is called the same.
      const own = names.has(name) ? `${name} of marks` : name;
      const step = max - min > 10 ? 1 : 0.05;
      return { ...{ id, name: own, hint, min, max, step, unit }, kind: 'mark' as const };
    }),
  ];
}

/** Where marks go from and to at first, in the units of the target: seen at once, but no caricature. */
const MARK_STARTS: Record<MarkTarget, readonly [FeatureId, number, number]> = {
  'mark.weight': ['loudness', 0.4, 2],
  'mark.size': ['loudness', 0.5, 1.5],
  'mark.turn': ['brightness', -40, 40],
  'mark.across': ['balance', -8, 8],
  'mark.down': ['brightness', 8, -8],
  'mark.density': ['attacks', 0.25, 1],
  'mark.opacity': ['loudness', 0.25, 1],
};

export const toShare = ({ min, max }: Target, value: number): number =>
  Math.max(0, Math.min(1, (value - min) / (max - min)));
export const fromShare = ({ min, max }: Target, share: number): number => min + share * (max - min);

/** A first way to steer something, which the music and the present drawing suggest. */
export function startMapping(object: ArtObject, target: Target): Mapping {
  if (isMarkTarget(target.id)) {
    const [from, low, high] = MARK_STARTS[target.id];
    return {
      ...newMapping(from, target.id),
      smooth: 0.2,
      output: [toShare(target, low), toShare(target, high)],
    };
  }
  // Loudness hardly moves a threshold, since loud marks pass it anyway. With
  // brightness, dull moments empty out and bright ones stay.
  if (target.id === 'clear') {
    return { ...newMapping('brightness', 'clear'), smooth: 0.5, output: [1, 0] };
  }
  // Around where the setting is now, so that the drawing stays recognizable.
  const now = toShare(target, object.params[target.id] ?? target.min);
  const from = Math.max(0, Math.min(0.5, now - 0.25));
  // Settings shape whole outlines, which every flicker of the sound would fray.
  return { ...newMapping('loudness', target.id), smooth: 0.5, output: [from, from + 0.5] };
}

/** The one that counts when a document joins the same thing twice, as `generate` has it. */
export const mappingTo = ({ mappings }: ArtObject, to: string): Mapping | undefined =>
  mappings.findLast((mapping) => mapping.to === to && !mapping.off) ??
  mappings.findLast((mapping) => mapping.to === to);

/** Those that the present form has a use for, in the order they were added. */
export function mappingsOf(object: ArtObject): { target: Target; mapping: Mapping }[] {
  const targets = new Map(targetsOf(object.family, object.form).map((one) => [one.id, one]));
  return [...new Set(object.mappings.map(({ to }) => to))].flatMap((to) => {
    const [target, mapping] = [targets.get(to), mappingTo(object, to)];
    return target && mapping ? [{ target, mapping }] : [];
  });
}

export function addMapping(object: ArtObject, to: string): ArtObject {
  const target = targetsOf(object.family, object.form).find(({ id }) => id === to);
  if (!target || object.mappings.some((mapping) => mapping.to === to)) return object;
  return { ...object, mappings: [...object.mappings, startMapping(object, target)] };
}

export function setMapping(object: ArtObject, to: string, part: Partial<Mapping>): ArtObject {
  const now = mappingTo(object, to);
  if (!now) return object;
  const next: Mapping = { ...now, ...part, to };
  return {
    ...object,
    mappings: object.mappings.flatMap((mapping) =>
      mapping.to !== to ? [mapping] : mapping === now ? [next] : [],
    ),
  };
}

/** As it was when it was added, without what was changed since. */
export function restartMapping(object: ArtObject, to: string): ArtObject {
  const target = targetsOf(object.family, object.form).find(({ id }) => id === to);
  return target ? setMapping(object, to, { ...PLAIN, ...startMapping(object, target) }) : object;
}
const PLAIN: Partial<Mapping> = { with: undefined, off: undefined };

export function dropMapping(object: ArtObject, to: string): ArtObject {
  const mappings = object.mappings.filter((mapping) => mapping.to !== to);
  return mappings.length === object.mappings.length ? object : { ...object, mappings };
}

export const COMBINES: readonly { id: Combine; name: string; hint: string }[] = [
  { id: 'multiply', name: 'Both at once', hint: 'High only where both are high.' },
  { id: 'add', name: 'Added up', hint: 'Each adds to the other.' },
  { id: 'most', name: 'Whichever is higher', hint: 'One is enough.' },
  { id: 'least', name: 'Whichever is lower', hint: 'The weaker one decides.' },
  { id: 'minus', name: 'First without second', hint: 'High where only the first is.' },
];

const JOINED: Record<Combine, (a: string, b: string) => string> = {
  multiply: (a, b) => `${a} together with ${b}`,
  add: (a, b) => `${a} plus ${b}`,
  most: (a, b) => `the higher of ${a} and ${b}`,
  least: (a, b) => `the lower of ${a} and ${b}`,
  minus: (a, b) => `${a} without ${b}`,
};

/** What a mapping does, in one sentence. */
export function sayMapping(target: Target, mapping: Mapping): string {
  const { from, with: second, output, invert, input } = mapping;
  const round = (value: number) =>
    Number(value.toFixed(target.step >= 1 ? 0 : target.step >= 0.1 ? 1 : 2));
  const [low, high] = output.map((share) => `${round(fromShare(target, share))}${target.unit}`);
  const [quiet, loud] = invert ? [high, low] : [low, high];
  const name = FEATURES[from].name.toLowerCase();
  const what = second ? JOINED[second.how](name, FEATURES[second.from].name.toLowerCase()) : name;
  if (quiet === loud) return `${target.name} stays at ${quiet}.`;
  const [first, last] = input.map((value) => `${Math.round(value * 100)}%`);
  if (input[0] === input[1]) {
    return `${target.name} is ${quiet}, and ${loud} once ${what} reaches ${first}.`;
  }
  const between = input[0] === 0 && input[1] === 1 ? '' : ` from ${first} to ${last}`;
  return `${target.name} goes from ${quiet} to ${loud} as ${what} rises${between}.`;
}
