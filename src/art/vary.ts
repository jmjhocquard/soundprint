import { createRandom } from '../audio/random.ts';
import type { ParamSpec, Params } from './types.ts';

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
    if (spec.names || (spec.forms && !spec.forms.includes(form))) continue;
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
