import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { generate } from '../src/art/generate.ts';
import type { Layer } from '../src/art/geometry.ts';
import { LiveTextError, pageContent, toPdf } from '../src/render/pdf.ts';
import { byWidth, type Pen, traceMark } from '../src/render/pen.ts';
import { pixelSize } from '../src/render/png.ts';
import { escapeXml, toSvg } from '../src/render/svg.ts';
import { compose } from '../src/sheet/compose.ts';
import type { Sheet } from '../src/sheet/model.ts';
import { FORMATS, type Settings, sheetSize } from '../src/sheet/options.ts';
import { PRESETS } from '../src/sheet/presets.ts';
import { openingSettings } from '../src/studio/settings.ts';
import { requestFor } from '../src/studio/useArtwork.ts';
import { loadTestType } from './support/fonts.ts';
import { demoMap } from './support/sounds.ts';

const type = loadTestType();
const WORDS = { title: 'Ballast', artist: 'Soundprint demo', note: 'Drum machine' };
const MM = [406.4, 508] as const;

function make(preset: string, patch: Partial<Settings> = {}): Sheet {
  const settings = { ...openingSettings(WORDS, preset), ...patch };
  const map = demoMap('glasswork');
  const layout = compose(settings, map, 'take.wav', type);
  return { ...layout, layers: generate(map, requestFor(settings, layout)) };
}

const marksOf = (layers: readonly Layer[]) => layers.reduce((n, { times }) => n + times.length, 0);

describe('pen', () => {
  const log = (layer: Layer, mark = 0) => {
    const moves: string[] = [];
    const pen: Pen = {
      move: (x, y) => moves.push(`M${x},${y}`),
      line: (x, y) => moves.push(`L${x},${y}`),
      curve: (a, b, x, y) => moves.push(`Q${a},${b},${x},${y}`),
      circle: (x, y, r) => moves.push(`O${x},${y},${r}`),
      close: () => moves.push('Z'),
    };
    traceMark(layer, mark, pen);
    return moves.join(' ');
  };
  const lines = (smooth: boolean, closed: boolean): Layer => ({
    ...{ kind: 'lines', ink: 0, smooth, closed },
    points: Float32Array.of(9, 9, 9, 9, 0, 0, 4, 0, 4, 4, 0, 4),
    starts: Uint32Array.of(0, 2, 6),
    widths: Float32Array.of(1, 2),
    times: Float32Array.of(0, 1),
  });

  it('draws only the mark it was asked for, with corners or curves', () => {
    expect(log(lines(false, false), 1)).toBe('M0,0 L4,0 L4,4 L0,4');
    expect(log(lines(false, true), 1)).toBe('M0,0 L4,0 L4,4 L0,4 Z');
    expect(log(lines(true, false), 1)).toBe('M0,0 Q4,0,4,2 Q4,4,0,4');
    expect(log(lines(true, true), 1)).toBe('M0,2 Q0,0,2,0 Q4,0,4,2 Q4,4,2,4 Q0,4,0,2 Z');
  });

  it('gathers line weights without losing a mark', () => {
    for (const { id } of PRESETS) {
      for (const layer of make(id).layers) {
        if (layer.kind !== 'lines') continue;
        const groups = [...byWidth(layer).entries()];
        expect(groups.flatMap(([, marks]) => marks).length).toBe(layer.times.length);
        for (const [width, marks] of groups) {
          for (const mark of marks) {
            expect(Math.abs(width - (layer.widths[mark] as number))).toBeLessThanOrEqual(0.25);
          }
        }
      }
    }
  });
});

describe('SVG', () => {
  it.each(PRESETS.map(({ id }) => id))('%s is all paths, one group for each ink', (id) => {
    const sheet = make(id);
    const svg = toSvg(sheet, { paper: true, millimetres: MM });
    expect(svg).not.toMatch(/NaN|Infinity|undefined|<text|<image/);
    expect(svg).toContain('width="406.4mm" height="508mm"');
    expect(svg.match(/<g id="ink-/g) ?? []).toHaveLength(sheet.layers.length);
    const art = svg.slice(svg.indexOf('id="artwork"'), svg.indexOf('id="type"'));
    expect(art.match(/M/g) ?? []).toHaveLength(marksOf(sheet.layers));
    const colours = new Set(svg.match(/#[0-9A-F]{6}/gi));
    for (const colour of colours) expect([sheet.paper, ...sheet.inks]).toContain(colour);
  });

  it('leaves the paper out when asked', () => {
    expect(toSvg(make('knot'), { paper: true })).toContain('id="paper"');
    expect(toSvg(make('knot'), { paper: false })).not.toContain('id="paper"');
  });

  it('keeps the overprint as a blend mode that reaches the paper', () => {
    const overprint = make('screenprint', { overprint: true });
    const svg = toSvg(overprint, { paper: true });
    const inks = svg.match(/<g id="ink-[^>]*>/g) ?? [];
    expect(inks.length).toBeGreaterThan(1);
    for (const ink of inks) expect(ink).toContain('mix-blend-mode:multiply');
    // Anything but an id here would make a group of its own, which the paper cannot shine through.
    expect(svg).toContain('<g id="artwork">');
  });

  it('escapes markup and drops characters XML forbids', () => {
    expect(escapeXml(`<&>"'\u0000\u0008é😀\ud800`)).toBe('&lt;&amp;&gt;&quot;&#39;é😀');
    const svg = toSvg(make('knot', { title: '</title><script>"&' }), { paper: true });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('<title>&lt;/title&gt;&lt;script&gt;&quot;&amp;</title>');
  });

  it('holds characters the fonts lack as text', () => {
    const svg = toSvg(make('knot', { title: '夜のバス' }), { paper: true });
    expect(svg).toContain('夜のバス</text>');
  });
});

describe('PDF', () => {
  const read = async (sheet: Sheet, paper = true) =>
    Buffer.from(await (await toPdf(sheet, { paper, millimetres: MM })).arrayBuffer());

  it('states the real sheet size, and every offset in its table is right', async () => {
    const bytes = await read(make('knot'));
    const text = bytes.toString('latin1');
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text).toContain('/MediaBox [0 0 1152 1440]');
    const table = Number(text.match(/startxref\n(\d+)/)?.[1]);
    expect(text.slice(table, table + 4)).toBe('xref');
    const objects = [...text.matchAll(/^\d+ 0 obj$/gm)].length;
    const offsets = [...text.slice(table).matchAll(/^(\d{10}) 00000 n /gm)].map((m) =>
      Number(m[1]),
    );
    expect(offsets).toHaveLength(objects);
    offsets.forEach((offset, i) => {
      expect(text.slice(offset, offset + 7)).toBe(`${i + 1} 0 obj`);
    });
  });

  it('packs exactly the page it describes', async () => {
    const sheet = make('testcard');
    const bytes = await read(sheet);
    const start = bytes.indexOf('stream\n') + 7;
    const length = Number(bytes.toString('latin1').match(/\/Length (\d+)/)?.[1]);
    const page = inflateSync(bytes.subarray(start, start + length)).toString();
    expect(page).toBe(pageContent(sheet, true, 1152, 1440).page);
  });

  it.each(PRESETS.map(({ id }) => id))(
    '%s has the same marks as the SVG, in plain numbers',
    (id) => {
      const sheet = make(id);
      const content = pageContent(sheet, true, 1152, 1440);
      const page = [content.page, ...content.plates].join('\n');
      expect(page).not.toMatch(/NaN|Infinity|undefined|\de[-+]?\d/);
      const operators = page.split('\n');
      const moves = operators.filter((line) => line.endsWith(' m')).length;
      const letters = sheet.nodes.reduce(
        (n, node) => n + (node.kind === 'path' ? (node.d.match(/M/g) ?? []).length : 0),
        0,
      );
      expect(moves).toBe(marksOf(sheet.layers) + letters);
      expect(operators.filter((line) => line === 'q')).toHaveLength(2);
      expect(operators.filter((line) => line === 'Q')).toHaveLength(2);
      const widths = new Set(
        sheet.layers.flatMap((layer) => (layer.kind === 'lines' ? [...byWidth(layer).keys()] : [])),
      );
      const written = operators
        .filter((line) => line.endsWith(' w'))
        .map((w) => Number.parseFloat(w));
      expect(new Set(written)).toEqual(widths);
    },
  );

  it('carries the overprint, and any title', async () => {
    const plain = (await read(make('screenprint', { overprint: false }))).toString('latin1');
    const over = (await read(make('screenprint', { overprint: true }))).toString('latin1');
    expect(plain).toContain('/BM /Normal');
    expect(plain).not.toContain('/BM /Multiply');
    expect(over).toContain('/BM /Multiply');
    const odd = (await read(make('knot', { title: 'É)(\\' }))).toString('latin1');
    expect(odd).toContain('/Title <FEFF00C900290028005C>');
  });

  it('puts an ink together before mixing it, so its own lines do not darken where they cross', async () => {
    const sheet = make('longshore', { overprint: true });
    const { page, plates } = pageContent(sheet, true, 1152, 1440);
    expect(plates).toHaveLength(sheet.layers.length);
    expect(page.match(/\/(Multiply|Screen) gs\n\/Plate\d Do/g)).toHaveLength(plates.length);
    const file = (await read(sheet)).toString('latin1');
    expect(file.match(/\/Subtype \/Form .*?\/S \/Transparency \/I true/g)).toHaveLength(
      plates.length,
    );
    expect(pageContent(make('longshore', { overprint: false }), true, 1, 1).plates).toEqual([]);
  });

  it('refuses text it cannot outline instead of dropping it', async () => {
    await expect(read(make('knot', { title: '夜' }))).rejects.toBeInstanceOf(LiveTextError);
  });

  it('leaves the paper out when asked', () => {
    const full = `0 0 ${sheetSize('fourfive', false).width} 3000 re f`;
    expect(pageContent(make('knot'), true, 1152, 1440).page).toContain(full);
    expect(pageContent(make('knot'), false, 1152, 1440).page).not.toContain(full);
  });
});

it('sets the longest side of every format to the PNG size', () => {
  for (const { id } of FORMATS) {
    for (const landscape of [false, true]) {
      const { width, height } = pixelSize(sheetSize(id, landscape), 6000);
      expect(Math.max(width, height)).toBe(6000);
      expect(width >= height || !landscape).toBe(true);
    }
  }
  expect(pixelSize(sheetSize('fourfive', false), 4000)).toEqual({ width: 3200, height: 4000 });
});
