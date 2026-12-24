import { DEMO_RATE, DEMOS, type DemoId, renderDemo } from '../../src/audio/demos.ts';
import { extract } from '../../src/audio/extract.ts';
import type { SoundMap } from '../../src/audio/soundmap.ts';

const measured = new Map<DemoId, SoundMap>();

/** Each built-in piece, measured once per test file. */
export function demoMap(id: DemoId): SoundMap {
  let map = measured.get(id);
  if (!map) {
    map = extract(renderDemo(id), DEMO_RATE);
    measured.set(id, map);
  }
  return map;
}
export const DEMO_IDS = DEMOS.map(({ id }) => id);
export const silentMap = () => extract([new Float32Array(44_100)], 44_100);
