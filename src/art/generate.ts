import type { SoundMap } from '../audio/soundmap.ts';
import { type FamilyId, familyOf } from './families.ts';
import type { Box, Layer } from './geometry.ts';
import { type InkPlan, inksOf } from './inks.ts';
import { follow, type Mapping } from './mapping.ts';
import { isMarkTarget, type MarkTarget, steerMarks } from './marks.ts';
import { gainAt, type Moment, marksAt } from './moment.ts';
import { Passage, type Range, type Reading } from './passage.ts';
import { isLive, type Params } from './types.ts';

/** What the artwork depends on. Words and colours are not here, so changing them costs nothing. */
export interface ArtRequest {
  family: FamilyId;
  form: string;
  params: Params;
  inks: InkPlan;
  mappings?: readonly Mapping[] | undefined;
  reading: Reading;
  seed: number;
  range: Range;
  box: Box;
  unit: number;
  offset?: { x: number; y: number } | undefined;
  /** In motion, the moment to draw. */
  moment?: Moment | undefined;
}

/** Fewer line units than this across, and there is no room for a drawing. */
const NARROWEST = 4;
/** A frame longer than this shows a strip out of the middle of a wider drawing. */
const LONGEST = 30;

/** The frame a drawing is made in. The page cuts it to the frame that was asked for. */
function roomFor({ x, y, width, height }: Box): Box {
  const least = Math.max(width, height) / LONGEST;
  const [wide, high] = [Math.max(width, least), Math.max(height, least)];
  return { x: x - (wide - width) / 2, y: y - (high - height) / 2, width: wide, height: high };
}

/** The same sound and request always give the same marks. */
export function generate(map: SoundMap, request: ArtRequest): Layer[] {
  const { params, form, reading, unit, offset } = request;
  if (!(Math.min(request.box.width, request.box.height) >= NARROWEST * unit)) return [];
  const box = roomFor(request.box);
  const family = familyOf(request.family);
  const whole = new Passage(map, request.range);
  const gain = request.moment && gainAt(request.moment, whole);
  const drawn = family.forms.find(({ id }) => id === form);
  const byLevels = drawn?.moves === 'levels';
  const passage = gain && byLevels ? whole.hushed(gain) : whole;
  const seed = (Math.imul(request.seed + 1, 0x9e3779b1) ^ map.seed) >>> 0;
  const inks = inksOf(request.inks, whole);

  const dials = new Map<string, (time: number) => number>();
  const onMarks = new Map<MarkTarget, (time: number) => number>();
  const allowed = drawn?.marks ?? [];
  for (const mapping of request.mappings ?? []) {
    if (mapping.off) continue;
    if (isMarkTarget(mapping.to)) {
      if (allowed.includes(mapping.to)) onMarks.set(mapping.to, follow(mapping, whole));
      continue;
    }
    const spec = family.params.find(({ id }) => id === mapping.to);
    if (!spec || !isLive(spec, form)) continue;
    const share = follow(mapping, whole);
    dials.set(spec.id, (time) => spec.min + share(time) * (spec.max - spec.min));
  }
  const dial = (id: string, time: number): number => {
    const steered = dials.get(id);
    if (steered) return steered(time);
    const value = params[id];
    if (value === undefined) throw new RangeError(`Missing parameter: ${id}`);
    return value;
  };
  const layers = family.draw({
    passage,
    box,
    form,
    params,
    inks,
    ink: inks.of,
    dial,
    reading,
    seed,
    unit,
    offset,
  });
  const steered = steerMarks(layers, onMarks, box, seed);
  return gain && !byLevels ? marksAt(steered, gain) : steered;
}
