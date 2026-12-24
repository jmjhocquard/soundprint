import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLASSIC_FAMILIES } from '../src/fonts/classic.ts';
import { type FontFamily, FontLibrary, nearestFace } from '../src/fonts/library.ts';
import { classicTypefaces } from './support/typefaces.ts';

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

  it('knows the typefaces of 1.x as the recorded sheets were compared with', async () => {
    const recorded = await classicTypefaces();
    const names: string[] = [];
    for (const { id, cap, loose, faces } of CLASSIC_FAMILIES) {
      names.push(id);
      expect(recorded.cuts(style(id)), id).toHaveLength(faces[0].files.length);
      expect(recorded.notes?.(id), id).toEqual({ cap, ...(loose && { loose }) });
    }
    expect(new Set(names).size).toBe(7);
  });
});
