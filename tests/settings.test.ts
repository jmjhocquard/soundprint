import { describe, expect, it } from 'vitest';
import { familyOf } from '../src/art/families.ts';
import { contrast } from '../src/sheet/compose.ts';
import { PALETTES, type Settings } from '../src/sheet/options.ts';
import { PRESETS, presetsOf } from '../src/sheet/presets.ts';
import {
  applyPreset,
  applyVariation,
  decodeSettings,
  encodeSettings,
  openingSettings,
  SEED_MAX,
  snap,
} from '../src/studio/settings.ts';

const WORDS = { title: 'Nuit – 夜 "&<', artist: 'Ångström', note: '14 March' };
const NO_HOLDS = { colour: false, type: false };
const open = (preset = 'headland') => openingSettings(WORDS, preset);
const pack = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url').replace(/=+$/, '');
const unpack = (text: string) => JSON.parse(Buffer.from(text, 'base64url').toString());

describe('presets', () => {
  it('only holds values its own controls could have set', () => {
    for (const { id, look } of PRESETS) {
      const family = familyOf(look.family);
      expect(
        family.forms.map((form) => form.id),
        id,
      ).toContain(look.form);
      expect(Object.keys(look.params).sort(), id).toEqual(family.params.map((p) => p.id).sort());
      for (const spec of family.params) {
        const value = look.params[spec.id] as number;
        expect(snap(spec, value), `${id} ${spec.id}`).toBe(value);
      }
    }
  });

  it('gives every family several presets with names of their own', () => {
    expect(new Set(PRESETS.map(({ name }) => name)).size).toBe(PRESETS.length);
    for (const family of ['strata', 'orbit', 'raster', 'field', 'score', 'phase'] as const) {
      expect(presetsOf(family).length).toBeGreaterThanOrEqual(3);
    }
  });

  it('prints words that can be read on every paper', () => {
    for (const { name, paper, inks } of PALETTES) {
      expect(contrast(paper, inks[0]), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps colours or type when they are held', () => {
    const mine: Settings = {
      ...open(),
      palette: 'signal',
      colours: { paper: '#101010', inks: ['#FFFFFF', '#FF0000', '#00FF00'] },
      voice: 'gothic',
      template: 'index',
    };
    const loose = applyPreset(mine, 'knot', NO_HOLDS);
    expect(loose).toMatchObject({ family: 'phase', colours: null, title: WORDS.title });
    expect(loose.voice).not.toBe('gothic');
    const held = applyPreset(mine, 'knot', { colour: true, type: true });
    expect(held).toMatchObject({ palette: 'signal', voice: 'gothic', template: 'index' });
    expect(held.colours).toEqual(mine.colours);
  });
});

describe('variations', () => {
  it('gives the same variation for the same number, whatever came before', () => {
    const straight = applyVariation(open('knot'), 77);
    const winding = applyVariation(
      applyVariation({ ...open('knot'), params: { ...open('knot').params, count: 9 } }, 5),
      77,
    );
    expect(winding.params).toEqual(straight.params);
    expect(applyVariation(straight, 0).params).toEqual(open('knot').params);
  });

  it('stays inside every control, on its steps, and moves counts in proportion', () => {
    for (const { id, look } of PRESETS) {
      const specs = familyOf(look.family).params;
      const seen = new Set<string>();
      for (const seed of [1, 2, 3, 50, 500, SEED_MAX]) {
        const { params } = applyVariation(open(id), seed);
        seen.add(JSON.stringify(params));
        for (const spec of specs) {
          const value = params[spec.id] as number;
          const from = look.params[spec.id] as number;
          expect(snap(spec, value), `${id} ${seed} ${spec.id}`).toBe(value);
          if (!spec.unit) {
            const room = Math.max(from * 0.35, 0) + spec.step;
            expect(Math.abs(value - from), `${id} ${seed} ${spec.id}`).toBeLessThanOrEqual(room);
          }
        }
      }
      expect(seen.size, id).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('links', () => {
  it('rebuilds every setting', () => {
    for (const { id } of PRESETS) {
      const settings: Settings = {
        ...applyVariation(open(id), 42),
        format: 'iso',
        landscape: true,
        colours: { paper: '#ABCDEF', inks: ['#000000', '#123456', '#654321'] },
        range: { from: 0.125, to: 0.5 },
      };
      const link = encodeSettings(settings);
      expect(link).toMatch(/^[\w-]+$/);
      expect(decodeSettings(link)).toEqual(settings);
    }
  });

  it('refuses links the app could not have written', () => {
    const good = unpack(encodeSettings(open()));
    const bad: Record<string, unknown>[] = [
      { v: 2 },
      { family: 'nope' },
      { form: 'disc' },
      { preset: 'knot' },
      { params: null },
      { params: { ...good.params, rows: 'many' } },
      { palette: '__proto__' },
      { colours: { paper: 'red;}', inks: ['#000000', '#000000', '#000000'] } },
      { colours: { paper: '#000000', inks: ['#000000'] } },
      { title: 5 },
      { range: { from: 0.5, to: 0.5 } },
      { range: { from: 0.9, to: 0.1 } },
      { seed: null },
    ];
    for (const patch of bad) {
      expect(decodeSettings(pack({ ...good, ...patch })), JSON.stringify(patch)).toBeNull();
    }
    for (const text of ['', '!!!', 'AAAA', pack(null), pack([]), 'x'.repeat(7000)]) {
      expect(decodeSettings(text)).toBeNull();
    }
    expect(decodeSettings(pack(good))).toEqual(open());
  });

  it('brings numbers back into range and cuts long words', () => {
    const good = unpack(encodeSettings(open()));
    const read = decodeSettings(
      pack({ ...good, params: { ...good.params, rows: 1e9 }, title: 'x'.repeat(500), extra: 1 }),
    );
    const rows = familyOf('strata').params.find(({ id }) => id === 'rows');
    expect(read?.params.rows).toBe(rows?.max);
    expect(read?.title).toHaveLength(80);
    expect(read).not.toHaveProperty('extra');
  });
});
