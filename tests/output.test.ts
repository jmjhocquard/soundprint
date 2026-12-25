import { inflateSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { generate } from '../src/art/generate.ts';
import type { Layer } from '../src/art/geometry.ts';
import type { Doc } from '../src/doc/types.ts';
import { PRESETS } from '../src/editor/presets.ts';
import { toPdf } from '../src/output/pdf.ts';
import { toSvg } from '../src/output/svg.ts';
import { evaluate } from '../src/scene/evaluate.ts';
import type { Scene, SceneNode } from '../src/scene/types.ts';
import { openingDoc } from '../src/studio/start.ts';
import type { Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';
import { libraryTypefaces } from './support/typefaces.ts';

/*
 * The files themselves. Whether they look like the sheet is checked in a
 * browser and with Poppler, in e2e/output.spec.ts.
 */

let faces: Typefaces;
beforeAll(async () => {
  faces = await libraryTypefaces(undefined);
});

/** A finished sheet, with artwork that was really drawn. */
function finished(doc: Doc): Scene {
  const map = demoMap('glasswork');
  const drawn = new Map<string, readonly Layer[]>();
  const resources = { faces, sound: () => map, art: (key: string) => drawn.get(key) };
  for (const { key, request } of evaluate(doc, resources).missing) {
    drawn.set(key, generate(map, request));
  }
  return evaluate(doc, resources).scene;
}
const sheet = (preset: number, change: Partial<Doc> = {}): Scene =>
  finished({ ...(PRESETS[preset]?.apply(openingDoc()) as Doc), ...change });

const inksIn = (nodes: readonly SceneNode[]): number =>
  nodes.reduce(
    (sum, node) =>
      sum +
      (node.kind === 'art' ? node.inks.length : node.kind === 'branch' ? inksIn(node.children) : 0),
    0,
  );

const how = { ground: true, bleed: false, pictures: () => undefined };
const svgOf = (scene: Scene, change = {}) => toSvg(scene, { ...how, unit: 'mm', ...change });
const pdfOf = async (scene: Scene, change = {}) =>
  Buffer.from(await (await toPdf(scene, { ...how, marks: false, ...change })).arrayBuffer());

/** Everything a PDF draws, unpacked. */
function drawnIn(bytes: Buffer): string[] {
  const text = bytes.toString('latin1');
  return [...text.matchAll(/<<(.*?)\/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/g)]
    .filter(([, entries]) => !entries?.includes('/Image'))
    .map((match) => {
      const from = match.index + match[0].length;
      return inflateSync(bytes.subarray(from, from + Number(match[2]))).toString('latin1');
    });
}

/** Two of each collection would take minutes. Every fifth preset has all kinds of drawings in it. */
const SOME = PRESETS.map((preset, i) => [preset.name, i] as const).filter(([, i]) => i % 5 === 0);

describe('an SVG', () => {
  it.each(SOME)('of %s is whole, and draws with paths alone', async (_, i) => {
    const scene = sheet(i);
    const svg = await svgOf(scene);
    // Colours and packed pixels may look like numbers with an exponent.
    const numbers = svg.replace(/#[\da-f]{6}|data:[^"]+/gi, '');
    expect(numbers).not.toMatch(/NaN|Infinity|undefined|<text|<script|\de[-+]?\d/);
    expect(svg).toContain(`width="${scene.width}mm" height="${scene.height}mm"`);
    // One group for each ink of each artwork.
    expect(svg.match(/<g id="[^"]*ink-\d+[^"]*"/g) ?? []).toHaveLength(inksIn(scene.nodes));
    // What is opened is closed, and every name is used once.
    const tags = [...svg.matchAll(/<(\/?)([a-z][\w:]*)[^>]*?(\/?)>/gi)];
    const open: string[] = [];
    for (const [, closing, name = '', alone] of tags) {
      if (closing) expect(open.pop()).toBe(name);
      else if (!alone) open.push(name);
    }
    expect(open).toEqual([]);
    const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(id);
  });

  it('leaves the paper out when asked, and takes the bleed along', async () => {
    const plain = sheet(1);
    expect(await svgOf(plain)).toContain('id="paper"');
    expect(await svgOf(plain, { ground: false })).not.toContain('id="paper"');
    const wide = { ...plain, bleed: 3 };
    const { width, height } = plain;
    expect(await svgOf(wide, { bleed: true })).toContain(
      `viewBox="-3 -3 ${width + 6} ${height + 6}"`,
    );
  });

  it('holds no markup but its own, whatever things are called', async () => {
    const evil = '</title><script>alert(1)</script>"\'&\u0000\u0008\ud800';
    const doc = openingDoc();
    const scene = finished({
      ...doc,
      name: evil,
      details: { ...doc.details, title: evil },
      objects: doc.objects.map((object) => ({ ...object, name: evil })),
    });
    const svg = await svgOf(scene);
    expect(svg).not.toContain('<script');
    expect(svg).toContain('&lt;/title&gt;&lt;script&gt;');
    // Neither these nor half of a letter may stand in XML.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is looked for
    expect(svg).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
    expect(svg).not.toMatch(/\p{Surrogate}/u);
  });
});

describe('a PDF', () => {
  it.each(SOME)('of %s is whole, and draws in plain numbers', async (_, i) => {
    const bytes = await pdfOf(sheet(i));
    const text = bytes.toString('latin1');
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    const table = Number(text.match(/startxref\n(\d+)\n%%EOF\n$/)?.[1]);
    expect(text.slice(table, table + 4)).toBe('xref');
    const objects = [...text.matchAll(/^\d+ 0 obj$/gm)].length;
    const offsets = [...text.slice(table).matchAll(/^(\d{10}) 00000 n /gm)].map(([, at]) =>
      Number(at),
    );
    expect(offsets).toHaveLength(objects);
    offsets.forEach((offset, at) => {
      expect(text.slice(offset, offset + `${at + 1} 0 obj`.length)).toBe(`${at + 1} 0 obj`);
    });
    // Whatever is named is there.
    for (const [, number] of text.matchAll(/ (\d+) 0 R/g)) {
      expect(Number(number)).toBeLessThanOrEqual(objects);
    }
    const drawn = drawnIn(bytes);
    expect(drawn.length).toBeGreaterThan(0);
    for (const part of drawn) {
      expect(part).not.toMatch(/NaN|Infinity|undefined|\de[-+]?\d/);
      const operators = part
        .split('\n')
        .flatMap((line) => line.match(/(?:^|\s)[qQ]$|^[qQ]\b/g) ?? []);
      const count = (sign: string) => operators.filter((one) => one.trim() === sign).length;
      expect(count('q')).toBe(count('Q'));
    }
  });

  it('is as large as the sheet, with its boxes around each other', async () => {
    const scene = { ...sheet(1), width: 210, height: 297, bleed: 3 };
    const boxes = async (change: object) => {
      const text = (await pdfOf(scene, change)).toString('latin1');
      return ['MediaBox', 'BleedBox', 'TrimBox'].map((name) =>
        text
          .match(new RegExp(`/${name} \\[([^\\]]+)\\]`))?.[1]
          ?.split(' ')
          .map((value) => Math.round((Number(value) * 25.4 * 100) / 72) / 100),
      );
    };
    const sheetOnly = [0, 0, 210, 297];
    expect(await boxes({})).toEqual([sheetOnly, sheetOnly, sheetOnly]);
    expect(await boxes({ bleed: true })).toEqual([
      [0, 0, 216, 303],
      [0, 0, 216, 303],
      [3, 3, 213, 300],
    ]);
    const [media, bleed, trim] = await boxes({ bleed: true, marks: true });
    // The marks stand outside everything that is printed.
    expect(media).toEqual([0, 0, 232, 319]);
    expect(bleed).toEqual([8, 8, 224, 311]);
    expect(trim).toEqual([11, 11, 221, 308]);
  });

  it('carries any title without letting it out of its place', async () => {
    const scene = { ...sheet(1), title: 'É)(\\ 夜' };
    const text = (await pdfOf(scene)).toString('latin1');
    expect(text).toContain('/Title <FEFF00C900290028005C0020591C>');
  });

  it('leaves the paper out when asked', async () => {
    const scene = sheet(1);
    const [all = '', bare = ''] = (
      await Promise.all([pdfOf(scene), pdfOf(scene, { ground: false })])
    ).map((bytes) => drawnIn(bytes).at(-1));
    expect(bare.length).toBeLessThan(all.length);
    expect(all.endsWith(bare.slice(-200))).toBe(true);
  });
});
