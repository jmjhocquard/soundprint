import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATALOGUE } from '../src/fonts/catalogue.ts';
import { type FontFamily, FontLibrary, nearestFace } from '../src/fonts/library.ts';
import { standInsFor } from '../src/fonts/stand-ins.ts';
import { shapeLine } from '../src/text/shape.ts';
import { fontFile } from './support/typefaces.ts';

const file = (name: string, weight: number, subset = 'latin') =>
  `@fontsource/${name}/files/${name}-${subset}-${weight}-normal.woff`;
const GROTESK: FontFamily = {
  ...{ id: 'grotesk', name: 'Grotesk', cap: 0.7 },
  faces: [
    { weight: 900, files: [file('schibsted-grotesk', 900), 'ext'] },
    { weight: 900, italic: true, files: ['italic'] },
  ],
};
const SERIF: FontFamily = {
  ...{ id: 'serif', name: 'Serif' },
  faces: [{ weight: 400, files: [file('gloock', 400)] }],
};
const style = (font: string, change = {}) => ({ font, italic: false, axes: {}, ...change });

const read = (path: string): ArrayBuffer => {
  const bytes = readFileSync(new URL(`../node_modules/${path}`, import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
};
function library(broken: readonly string[] = []) {
  const asked: string[] = [];
  const failing = new Set(broken);
  const fonts = new FontLibrary([GROTESK, SERIF], async (url) => {
    asked.push(url);
    if (failing.has(url)) throw new Error('offline');
    return read(url === 'ext' ? file('schibsted-grotesk', 900, 'latin-ext') : url);
  });
  return { fonts, asked, failing };
}

describe('the font library', () => {
  it('answers at once, fetches each file one time and tells when it is there', async () => {
    const { fonts, asked } = library();
    let told = 0;
    fonts.subscribe(() => told++);
    const before = fonts.faces;
    expect(fonts.state(style('grotesk'))).toBe('idle');
    expect(before.cuts(style('grotesk'))).toEqual([]);
    expect(before.cuts(style('grotesk'))).toEqual([]);
    expect(fonts.state(style('grotesk'))).toBe('loading');
    await fonts.load([style('grotesk')]);
    expect(fonts.state(style('grotesk'))).toBe('ready');
    expect(asked).toHaveLength(2);
    expect(told).toBe(1);
    // Set texts are remembered by this object, so it has to be another one.
    expect(fonts.faces).not.toBe(before);
    // Both files of the face: plain letters in the first, others in the second.
    const [plain, extended] = fonts.faces.cuts(style('grotesk'));
    expect(plain?.font.covers(0x41)).toBe(true);
    expect(extended?.font.covers(0x141)).toBe(true);
    expect(fonts.faces.notes?.('grotesk')?.cap).toBe(0.7);
  });

  it('stands in for a font that cannot be had, and says so', async () => {
    const { fonts, failing } = library([file('gloock', 400)]);
    await fonts.load([style('serif'), style('nowhere')]);
    expect(fonts.state(style('serif'))).toBe('failed');
    expect(fonts.state(style('nowhere'))).toBe('unknown');
    const [standIn] = fonts.faces.cuts(style('grotesk'));
    expect(standIn).toBeDefined();
    expect(fonts.faces.cuts(style('serif'))[0]).toBe(standIn);
    expect(fonts.faces.cuts(style('nowhere'))[0]).toBe(standIn);
    expect(fonts.faces.notes?.('serif')).toMatchObject({ id: 'grotesk' });
    failing.clear();
    fonts.retry();
    await fonts.load([style('serif')]);
    expect(fonts.state(style('serif'))).toBe('ready');
    expect(fonts.faces.cuts(style('serif'))[0]).not.toBe(standIn);
  });

  it('does not wait for ever when nothing can be fetched', async () => {
    const { fonts } = library([file('schibsted-grotesk', 900), file('gloock', 400)]);
    await fonts.load([style('serif')]);
    expect(fonts.faces.cuts(style('serif'))).toEqual([]);
  });

  it('picks the slope first, then the nearest weight', () => {
    const family: FontFamily = {
      ...{ id: 'x', name: 'X' },
      faces: [
        { weight: 400, files: ['regular'] },
        { weight: 800, files: ['heavy'] },
        { italic: true, files: ['italic'] },
      ],
    };
    const pick = (change: object) => nearestFace(family, style('x', change)).files[0];
    expect(pick({})).toBe('regular');
    expect(pick({ axes: { wght: 700 } })).toBe('heavy');
    expect(pick({ italic: true, axes: { wght: 700 } })).toBe('italic');
  });
});

describe('letters that a font lacks', () => {
  const own: Pick<FontFamily, 'id' | 'name'> = { id: 'serif', name: 'Serif' };
  const face = (file: string) => ({ files: [`fonts/${file}`] });
  const families: readonly [FontFamily, ...FontFamily[]] = [
    { ...own, faces: [{ weight: 400, files: [file('gloock', 400)] }] },
    {
      ...{ id: 'noto-sans-thai', name: 'Thai' },
      faces: [face('noto-sans-thai/NotoSansThai-wdth-wght.woff2')],
    },
    { id: 'noto-sans-jp', name: 'JP', faces: [face('noto-sans-jp/NotoSansJP-wght.woff2')] },
    { id: 'noto-sans', name: 'Noto', faces: [face('noto-sans/NotoSans-wdth-wght.woff2')] },
  ];
  function lending(offline = false) {
    const asked: string[] = [];
    const net = { offline };
    const fonts = new FontLibrary(families, async (url) => {
      asked.push(url);
      if (!url.startsWith('fonts/')) return read(url);
      if (net.offline) throw new Error('offline');
      return fontFile(url.slice(6));
    });
    return { fonts, asked, net };
  }
  const look = style('serif');

  it('come from a font for their script, and nothing is set until it is there', async () => {
    const { fonts, asked } = lending();
    await fonts.load([look]);
    expect(fonts.faces.cuts(look, 'Plain words')).toHaveLength(1);
    expect(asked).toHaveLength(1);
    expect(fonts.faces.cuts(look, 'Sea ทะเล')).toEqual([]);
    expect(fonts.lending).toBe(true);
    await fonts.load([look]);
    expect(fonts.lending).toBe(false);
    const cuts = fonts.faces.cuts(look, 'Sea ทะเล');
    expect(cuts).toHaveLength(2);
    expect(shapeLine('Sea ทะเล', cuts, { tracking: 0, features: {} }).missing).toBe('');
    // Other texts stay with the one font.
    expect(fonts.faces.cuts(look, 'Plain words')).toHaveLength(1);
  });

  it('are left out for good only when no font has them', async () => {
    const { fonts } = lending();
    await fonts.load([look]);
    const text = 'A \u{13000}';
    for (let i = 0; i < 3; i++) {
      fonts.faces.cuts(look, text);
      await fonts.load([look]);
    }
    const cuts = fonts.faces.cuts(look, text);
    expect(cuts.length).toBeGreaterThan(0);
    expect(shapeLine(text, cuts, { tracking: 0, features: {} }).missing).toBe('\u{13000}');
    expect(fonts.short).toBe(false);
  });

  it('are asked for again after a connection was lost', async () => {
    const { fonts, net } = lending(true);
    await fonts.load([look]);
    fonts.faces.cuts(look, '海の夜');
    await fonts.load([look]);
    // The words can be set, with signs for what is missing, and the library says why.
    expect(fonts.faces.cuts(look, '海の夜')).toHaveLength(1);
    expect(fonts.short).toBe(true);
    net.offline = false;
    fonts.retry();
    expect(fonts.short).toBe(false);
    await fonts.load([look]);
    fonts.faces.cuts(look, '海の夜');
    await fonts.load([look]);
    expect(fonts.faces.cuts(look, '海の夜')).toHaveLength(2);
  });

  it('are looked for where they are drawn as the language draws them', () => {
    expect(standInsFor('海', '海の夜')[0]).toBe('noto-sans-jp');
    expect(standInsFor('海', '海 바다')[0]).toBe('noto-sans-kr');
    expect(standInsFor('海', '静海')[0]).toBe('noto-sans-sc');
    expect(standInsFor('、', '海、の')[0]).toBe('noto-sans-jp');
    expect(standInsFor('🌊', 'Sea 🌊')[0]).toBe('noto-emoji');
    expect(standInsFor('ő', 'Eső')).toEqual(['noto-sans']);
    const known = new Set(CATALOGUE.map(({ id }) => id));
    const asked = ['海の', '바', 'ש', 'ع', 'ก', 'க', 'ক', 'अ', 'ა', 'Ա', '♪', 'ő'].flatMap(
      (one) => [...standInsFor([...one][0] as string, one)],
    );
    expect(asked.filter((id) => !known.has(id))).toEqual([]);
  });
});
