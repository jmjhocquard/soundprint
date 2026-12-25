import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CATALOGUE, specimenOf } from '../src/fonts/catalogue.ts';
import { unpackFont } from '../src/fonts/container.ts';
import { nearestFace } from '../src/fonts/library.ts';
import { OpenFont } from '../src/text/engine.ts';

const FONTS = fileURLToPath(new URL('../public/fonts/', import.meta.url));
const NOTICES = [
  'AUTHORS.txt',
  'CONTRIBUTORS.txt',
  'COPYRIGHT.txt',
  'FONTLOG.txt',
  'TRADEMARKS.txt',
];

interface Record {
  id: string;
  licence: string;
  licenceFile: string;
  notices: string[];
  copyright: string;
  commit: string;
  files: { file: string; bytes: number; sha256: string; source: { sha256: string } }[];
}
const manifest: { families: Record[] } = JSON.parse(readFileSync(`${FONTS}manifest.json`, 'utf8'));
const files = CATALOGUE.flatMap((family) =>
  family.faces.flatMap((face) => face.files.map((file) => ({ family, face, file }))),
);

function text(path: string): string {
  const bytes = readFileSync(path);
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
  return bytes.toString(wide ? 'utf16le' : 'utf8').replace(/\s+/g, ' ');
}

describe('the bundled fonts', () => {
  it('are the same in the catalogue and in the manifest', () => {
    expect(manifest.families.map(({ id }) => id)).toEqual(CATALOGUE.map(({ id }) => id));
    expect(new Set(CATALOGUE.map(({ id }) => id)).size).toBe(CATALOGUE.length);
    expect(manifest.families.flatMap((family) => family.files.map(({ file }) => file))).toEqual(
      files.map(({ file }) => file),
    );
  });

  it('hold the typefaces of 1.x', () => {
    const [grotesk, wide, condensed, ...others] = [
      ...['schibsted-grotesk', 'unbounded', 'big-shoulders'],
      ...['gloock', 'martian-mono', 'grenze-gotisch', 'fragment-mono'],
    ].map((id) => CATALOGUE.find((family) => family.id === id));
    expect([grotesk, wide, ...others]).not.toContain(undefined);
    expect(condensed?.axes.map(({ tag }) => tag)).toEqual(['wght', 'opsz']);
  });

  it('have the size and the hash the manifest gives', () => {
    const bytes = new Map(files.map(({ file, face }) => [file, face.bytes]));
    for (const { file, bytes: size, sha256, source } of manifest.families.flatMap((f) => f.files)) {
      const data = readFileSync(FONTS + file);
      expect(data.length, file).toBe(size);
      expect(bytes.get(file), file).toBe(size);
      expect(createHash('sha256').update(data).digest('hex'), file).toBe(sha256);
      expect(source.sha256, file).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('come with their licence, whole and with a holder of the copyright', () => {
    for (const { id, licence, licenceFile, copyright, commit } of manifest.families) {
      const words = text(FONTS + licenceFile);
      if (licence === 'OFL-1.1') {
        expect(words, id).toMatch(/SIL Open Font License/i);
        expect(words, id).toMatch(/must be distributed entirely under this license/i);
        expect(words, id).toMatch(/PROVIDED "AS IS"/i);
      } else {
        expect(licence, id).toBe('Apache-2.0');
        expect(words, id).toMatch(/Apache License Version 2\.0, January 2004/);
      }
      expect(copyright, id).toBeTruthy();
      expect(commit, id).toMatch(/^[0-9a-f]{40}$/);
    }
  });

  it('leave nothing in the folder that is not accounted for', () => {
    const known = new Set(['manifest.json', ...files.map(({ file }) => file)]);
    for (const family of CATALOGUE) known.add(specimenOf(family));
    for (const { id, licenceFile, notices } of manifest.families) {
      known.add(licenceFile);
      for (const notice of notices) {
        expect(NOTICES, id).toContain(notice);
        known.add(`${id}/${notice}`);
      }
    }
    const found = (readdirSync(FONTS, { recursive: true }) as string[])
      .map((path) => path.replaceAll('\\', '/'))
      .filter((path) => statSync(FONTS + path).isFile());
    expect(found.filter((path) => !known.has(path))).toEqual([]);
    expect([...known].filter((path) => !existsSync(FONTS + path))).toEqual([]);
  });

  it('have a drawn name, every one in a box of the same height', () => {
    for (const family of CATALOGUE) {
      const svg = readFileSync(FONTS + specimenOf(family), 'utf8');
      expect(svg, family.id).toMatch(
        /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ 220"><title>[^<]+<\/title><path d="M[-\d.a-zA-Z ]+"\/><\/svg>\n$/,
      );
      expect(svg.length, family.id).toBeLessThan(16_000);
    }
  });

  it('can each be reached by slope, width and weight', () => {
    for (const { family, face, file } of files) {
      const axes: { [tag: string]: number } = {};
      if (face.weight !== undefined) axes.wght = face.weight;
      if (face.width !== undefined) axes.wdth = face.width;
      const wanted = { font: family.id, italic: face.italic ?? false, axes };
      expect(nearestFace(family, wanted), file).toBe(face);
    }
  });

  it('open, have an alphabet, figures and a space, and what the catalogue says of them', async () => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ';
    for (const { family, face, file } of files) {
      const data = readFileSync(FONTS + file);
      const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
      const font = new OpenFont(await unpackFont(buffer as ArrayBuffer));
      const characters = family.symbols ? '🎵🌙' : alphabet;
      const missing = [...characters].filter((c) => !font.covers(c.codePointAt(0) as number));
      expect(missing, file).toEqual([]);
      const ranges = new Map(font.axes.map((axis) => [axis.tag, axis]));
      for (const axis of face.axes ?? family.axes) {
        expect(ranges.get(axis.tag)?.min, `${file} ${axis.tag}`).toBeCloseTo(axis.min, 2);
        expect(ranges.get(axis.tag)?.max, `${file} ${axis.tag}`).toBeCloseTo(axis.max, 2);
      }
    }
  }, 120_000);
});
