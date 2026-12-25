import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_FAMILIES } from '../src/art/families.ts';
import { LAYOUTS } from '../src/doc/layouts.ts';
import { NAMED_PALETTES } from '../src/doc/palettes.ts';
import { PRESET_GROUPS, PRESETS } from '../src/editor/presets.ts';
import { SHORTCUTS } from '../src/studio/shortcuts.ts';

const guide = readFileSync(new URL('../docs/guide.md', import.meta.url), 'utf8');

describe('the guide', () => {
  it('lists every shortcut under its present keys', () => {
    for (const { name, shortcuts } of SHORTCUTS) {
      const table = guide.split(`### ${name}\n`)[1]?.split('\n### ')[0] ?? '';
      const rows = table
        .split('\n')
        .filter((line) => line.startsWith('|'))
        .slice(2)
        .map((line) => line.split(' | ').map((cell) => cell.replace(/^\| | \|$/g, '').trim()));
      const keys = (all: readonly string[]) =>
        all.map((one) => `\`${one.replace('Mod', 'Ctrl')}\``).join(' or ');
      expect(rows, name).toEqual(shortcuts.map((one) => [one.name, keys(one.keys)]));
    }
  });

  it('counts right', () => {
    const forms = ALL_FAMILIES.reduce((sum, { forms }) => sum + forms.length, 0);
    for (const fact of [
      `${PRESETS.length} finished designs in ${PRESET_GROUPS.length} collections`,
      `${ALL_FAMILIES.length} families of drawing with ${forms} forms`,
      `one of ${NAMED_PALETTES.length} palettes`,
      `${LAYOUTS.length} layouts place`,
    ]) {
      expect(guide).toContain(fact);
    }
  });
});
