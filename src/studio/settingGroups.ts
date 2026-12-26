import type { FamilyId } from '../art/families.ts';
import { FEATURES } from '../art/features.ts';
import type { ParamSpec } from '../art/types.ts';
import { settingOf } from '../art/types.ts';
import type { ArtObject } from '../doc/types.ts';
import { followed, paramsOf } from '../editor/artwork.ts';

/**
 * What the settings of each drawing are about, in the words of that drawing.
 * Only for the eye: variations go through the settings in the order that the
 * family has them in, so that order may never follow this one.
 */
const GROUPS: Record<FamilyId, Readonly<Record<string, readonly string[]>>> = {
  strata: { Stack: ['rows', 'lean', 'mirror'], Ridges: ['relief', 'soften', 'weight', 'hatch'] },
  orbit: {
    Lines: ['turns', 'relief', 'weight'],
    Circle: ['size', 'hole', 'sweep', 'turn'],
    'On the sheet': ['x', 'y'],
  },
  raster: {
    Screen: ['pitch', 'levels', 'angle', 'strips', 'way'],
    Marks: ['gain', 'weight', 'soften'],
  },
  field: {
    Flow: ['force', 'scale', 'drift', 'turn', 'events'],
    Lines: ['lines', 'weight', 'swell'],
  },
  score: { Rows: ['detail', 'strips', 'level'], Marks: ['match', 'events', 'weight'] },
  phase: {
    Moments: ['count', 'between', 'length'],
    Figure: ['size', 'turn', 'lag', 'even'],
    Line: ['weight', 'soften'],
  },
  wave: {
    Rhythm: ['blocks', 'rows', 'loops', 'gap', 'teeth'],
    Shape: ['reach', 'sides', 'lean', 'weight'],
  },
  polar: {
    Pieces: ['moments', 'rings', 'fill'],
    Curve: ['size', 'hole', 'turn', 'bends'],
    'On the sheet': ['x', 'y'],
  },
  coil: { Path: ['lanes', 'turns', 'marks'], Marks: ['least', 'fill', 'gap', 'open'] },
  ribbon: {
    Bands: ['bands', 'stripes', 'weight', 'least'],
    Crossings: ['stages', 'clear', 'glide'],
  },
  pulse: { Beat: ['merge', 'group'], Shapes: ['size', 'least', 'gap', 'turn'] },
  blocks: { Cuts: ['areas', 'tilt', 'gap'], Filling: ['solid', 'bare', 'stripes', 'fill'] },
  chord: { Figures: ['moments', 'notes', 'weight', 'soften'], Clock: ['frame', 'turn', 'hole'] },
  diagram: { Blocks: ['cuts', 'tracks', 'broad', 'shift', 'gap'], Marks: ['detail', 'fill'] },
  mosaic: {
    Cuts: ['pieces', 'variety', 'tilt', 'gap', 'clear'],
    Finish: ['round', 'fade', 'shade', 'lines'],
  },
  modules: {
    Grid: ['across', 'stacks', 'gap', 'clear'],
    Blocks: ['largest', 'share', 'waist', 'lean', 'order'],
  },
  tiles: { Paving: ['across', 'split', 'clear'], Fans: ['lines', 'weight', 'thin'] },
  optic: {
    Figure: ['across', 'sources', 'depth', 'twist', 'corners', 'slide'],
    Ink: ['weight', 'contrast', 'lined'],
  },
  liquid: {
    Pool: ['drops', 'size', 'merge', 'hollow', 'length'],
    Outlines: ['echoes', 'gap', 'weight'],
  },
  hatch: {
    Bodies: ['pieces', 'figures', 'belly', 'size'],
    Shading: ['light', 'shade', 'lines', 'weight'],
  },
  grain: { Bodies: ['figures', 'light', 'throw'], Grains: ['spacing', 'size', 'spread'] },
  loom: {
    Weave: ['threads', 'fields', 'open', 'clear', 'fringe'],
    Yarn: ['weight', 'taper', 'gap'],
  },
  script: { Writing: ['signs', 'lines', 'slant'], Pen: ['weight', 'nib', 'contrast', 'split'] },
  trails: {
    Flight: ['feathers', 'trails', 'length', 'swerve'],
    Stroke: ['weight', 'taper', 'gap'],
  },
  solids: { City: ['across', 'height', 'clear', 'gap'], Faces: ['stripes', 'weight', 'tops'] },
  growth: {
    Growth: ['detail', 'reach', 'from', 'bend', 'petals', 'turn', 'open'],
    Strands: ['thick', 'tips'],
    Petal: ['least', 'half', 'gap'],
  },
};

export interface SettingGroup {
  name: string;
  specs: readonly ParamSpec[];
}

/** The settings that a form has a use for, by what they are about. */
export function groupsOf(family: FamilyId, form: string): SettingGroup[] {
  const specs = paramsOf(family, form);
  return Object.entries(GROUPS[family]).flatMap(([name, ids]) => {
    const own = ids.flatMap((id) => specs.find((spec) => spec.id === id) ?? []);
    return own.length > 0 ? [{ name, specs: own }] : [];
  });
}

export const isSwitch = ({ min, max, step }: ParamSpec): boolean =>
  min === 0 && max === 1 && step === 1;

/** What a group is set to, in one line, for when it is folded away. */
export const summaryOf = (
  specs: readonly ParamSpec[],
  object: Pick<ArtObject, 'params' | 'mappings'>,
): string =>
  specs
    .map((spec) => {
      const { label, min, step, unit = '', names } = spec;
      const from = followed(object, spec.id);
      if (from) return `${label} follows ${FEATURES[from].name.toLowerCase()}`;
      const value = settingOf(object.params, spec);
      if (names) return `${label} ${names[value - min]?.toLowerCase()}`;
      if (isSwitch(spec)) return `${label} ${value ? 'on' : 'off'}`;
      return `${label} ${Number(value.toFixed(step >= 1 ? 0 : 2))}${unit}`;
    })
    .join(', ');
