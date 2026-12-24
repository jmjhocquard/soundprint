import { describe, expect, it } from 'vitest';
import { analyse } from '../src/audio/analyse.ts';
import { DEMO_RATE, renderDemo } from '../src/audio/demo.ts';
import { pixelSize } from '../src/export/png.ts';
import { escapeXml, toSvg } from '../src/export/svg.ts';
import { compose } from '../src/poster/compose.ts';
import { figures, formatDuration, shorten } from '../src/poster/figures.ts';
import { CAP_HEIGHT } from '../src/poster/model.ts';
import { LAYOUTS, PALETTES, type PosterSettings, SHAPES } from '../src/poster/options.ts';
import { fitTitle, placeTitle } from '../src/poster/title.ts';
import { loadTypesetter } from './support/fonts.ts';

const type = loadTypesetter();
const demo = analyse(renderDemo(), DEMO_RATE);
const silence = analyse([new Float32Array(4410)], 44_100);
const SETTINGS: PosterSettings = {
  title: 'Ballast',
  layout: 'line',
  palette: 'acid',
  shape: 'portrait',
  detail: 2,
};
const make = (patch: Partial<PosterSettings>, analysis = demo) =>
  compose(analysis, 'take.wav', { ...SETTINGS, ...patch }, type);
const every = LAYOUTS.flatMap(({ id: layout }) =>
  SHAPES.map(({ id: shape }) => ({ layout, shape })),
);

describe('compose', () => {
  it.each(every)('draws $layout at $shape with finite numbers at every detail', (option) => {
    for (const analysis of [demo, silence]) {
      for (let detail = 0; detail <= 4; detail++) {
        const svg = toSvg(make({ ...option, detail }, analysis));
        expect(svg).not.toMatch(/NaN|Infinity|undefined/);
        expect(svg).not.toContain('<text');
      }
    }
  });

  it('is deterministic', () => {
    for (const option of every) expect(make(option)).toEqual(make(option));
  });

  it('draws a different poster for each layout and each detail', () => {
    const documents = LAYOUTS.flatMap(({ id: layout }) =>
      [0, 1, 2, 3, 4].map((detail) => toSvg(make({ layout, detail }))),
    );
    expect(new Set(documents).size).toBe(documents.length);
  });

  it('only prints colours from the chosen palette', () => {
    for (const palette of PALETTES) {
      const allowed: string[] = [palette.ink, palette.accent, palette.secondary];
      for (const option of every) {
        const poster = make({ ...option, palette: palette.id });
        expect(poster.background).toBe(palette.paper);
        for (const node of poster.nodes) expect(allowed).toContain(node.fill);
      }
    }
  });

  it('keeps part of an impulse on the sheet wherever it falls on the disc', () => {
    for (const { id: shape } of SHAPES) {
      for (let slot = 0; slot < 72; slot++) {
        const data = new Float32Array(7200);
        data[slot * 100 + 50] = 1;
        const poster = make({ layout: 'disc', shape, detail: 0 }, analyse([data], 44_100));
        const [disc, peak] = poster.nodes;
        if (disc?.kind !== 'path' || peak?.kind !== 'path') throw new Error('Expected paths.');
        const [startX = 0, centreY = 0, rim = 0] = disc.d.match(/[\d.]+/g)?.map(Number) ?? [];
        const centreX = startX - rim;
        const teeth = Array.from(peak.d.matchAll(/L([\d.-]+) ([\d.-]+)A([\d.]+)/g), (match) => ({
          x: Number(match[1]),
          y: Number(match[2]),
          radius: Number(match[3]),
        }));
        expect(teeth.filter(({ radius }) => radius > rim + 1)).toHaveLength(1);
        const tooth = teeth[slot];
        if (!tooth) throw new Error('Expected a tooth for the impulse.');
        expect(tooth.radius).toBeGreaterThan(rim + 1);
        // Follow the tooth back to the rim of the disc, where it starts.
        const x = centreX + ((tooth.x - centreX) * rim) / tooth.radius;
        const y = centreY + ((tooth.y - centreY) * rim) / tooth.radius;
        expect(x).toBeLessThanOrEqual(poster.width + 0.1);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(poster.height);
      }
    }
  });

  it('leaves an empty title blank and names the file Untitled', () => {
    const blank = make({ title: '   ' });
    expect(blank.title).toBe('Untitled');
    expect(blank.nodes.length).toBe(make({}).nodes.length - 1);
  });

  it('falls back to live text for characters the fonts lack', () => {
    const poster = make({ title: '夜のバス' });
    expect(poster.nodes.filter((node) => node.kind === 'text')).toHaveLength(1);
    expect(toSvg(poster)).toContain('夜のバス</text>');
  });
});

describe('typesetter', () => {
  it('adds tracking between glyphs but not after the last', () => {
    const plain = type.line('Tracked', 'mono', 100).width;
    expect(type.line('Tracked', 'mono', 100, 0.1).width).toBeCloseTo(plain + 6 * 10, 6);
  });

  it('mixes the latin and extended files in one line', () => {
    expect(type.line('Żółć șarpe', 'display', 100).place([1, 0, 0, 1, 0, 0], '#000').kind).toBe(
      'path',
    );
  });

  it('turns outlines a quarter clockwise', () => {
    const line = type.line('I', 'display', 100);
    const node = line.place([0, 1, -1, 0, 500, 40], '#000');
    if (node.kind !== 'path') throw new Error('Expected outlines.');
    const xs = Array.from(node.d.matchAll(/([\d.-]+) [\d.-]+/g), (match) => Number(match[1]));
    expect(Math.min(...xs)).toBeCloseTo(500, 0);
    expect(Math.max(...xs)).toBeCloseTo(570, 0);
  });
});

describe('live text', () => {
  it('counts an emoji family as one character', () => {
    const one = type.line('👨‍👩‍👧‍👦', 'display', 100).width;
    expect(one).toBe(type.line('😀', 'display', 100).width);
  });

  it('keeps the width it was measured at', () => {
    const measured = loadTypesetter(() => ({ width: 3, left: 0, ascent: 1, descent: 0.3 }));
    const poster = compose(
      demo,
      'a.wav',
      { ...SETTINGS, title: 'हिन्दी', layout: 'disc' },
      measured,
    );
    const node = poster.nodes.find((item) => item.kind === 'text');
    if (node?.kind !== 'text') throw new Error('Expected live text.');
    expect(node.width / node.size).toBeCloseTo(3, 6);
  });

  it('sets a file name in the figures font', () => {
    const poster = compose(demo, 'Ночь.wav', SETTINGS, type);
    const live = poster.nodes.filter((node) => node.kind === 'text');
    expect(live).toMatchObject([{ text: 'Ночь.wav', face: 'mono' }]);
  });
});

describe('fitTitle', () => {
  const box = { width: 1000, height: 300, depth: 60, maxLines: 3 };

  it.each([
    'A',
    'Ballast',
    'ÉÅŶ gjpqy',
    'Éyjafjallajökull Ångström Çağ',
    'The long slow train that never quite arrives at the station',
    'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbau',
  ])('keeps all the ink of "%s" inside the box, with no line touching the next', (title) => {
    const fitted = fitTitle(type, title, box);
    if (!fitted) throw new Error('Expected a title.');
    let above = 0;
    for (const node of placeTitle(fitted, [1, 0, 0, 1, 0, 0], '#000')) {
      if (node.kind !== 'path') throw new Error('Expected outlines.');
      const points = Array.from(node.d.matchAll(/([\d.-]+) ([\d.-]+)/g), (match) => ({
        x: Number(match[1]),
        y: Number(match[2]),
      }));
      const xs = points.map(({ x }) => x);
      const ys = points.map(({ y }) => y);
      expect(Math.min(...xs)).toBeCloseTo(0, 1);
      expect(Math.max(...xs)).toBeLessThanOrEqual(box.width + 0.1);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(above - 0.1);
      above = Math.max(...ys);
    }
    expect(above).toBeLessThanOrEqual(box.height + box.depth + 0.1);
  });

  it('fills the height with a short title', () => {
    expect(fitTitle(type, 'A', box)?.size).toBeCloseTo(box.height / CAP_HEIGHT.display, 6);
  });

  it('wraps only when that prints larger', () => {
    const title = 'one two three four five six seven';
    const sizes = [1, 2, 3].map(
      (maxLines) => fitTitle(type, title, { ...box, maxLines })?.size ?? 0,
    );
    expect(sizes[1]).toBeGreaterThan(sizes[0] ?? 0);
    expect(sizes[2]).toBe(sizes[1]);
  });

  it('has nothing to set for a blank title', () => {
    expect(fitTitle(type, '  ', box)).toBeNull();
  });
});

describe('figures', () => {
  it('prints measured values', () => {
    expect(figures(demo, 'a.wav')).toMatchObject({
      duration: '0:24',
      channels: 'Stereo',
      peak: 'Peak \u22121.0 dBFS',
    });
    expect(figures(silence, 'a.wav')).toMatchObject({
      duration: '0.100 s',
      peak: 'Peak \u2212inf dBFS',
      rms: 'RMS \u2212inf dBFS',
      crest: 'Crest n/a',
    });
  });

  it('never prints a negative zero', () => {
    const full = analyse([Float32Array.of(0.99999, -0.99999)], 44_100);
    expect(figures(full, 'a.wav').peak).toBe('Peak 0.0 dBFS');
  });

  it('formats durations and long names', () => {
    expect(formatDuration(59.6)).toBe('1:00');
    expect(formatDuration(600)).toBe('10:00');
    expect(shorten('short.wav', 18)).toBe('short.wav');
    expect(shorten('a-very-long-file-name.wav', 18)).toBe('a-very-lo\u2026name.wav');
  });
});

describe('export helpers', () => {
  it('escapes markup and drops characters XML forbids', () => {
    expect(escapeXml(`<&>"'\u0000\u0008é😀\ud800`)).toBe('&lt;&amp;&gt;&quot;&#39;é😀');
  });

  it('escapes the title in the SVG', () => {
    const svg = toSvg(make({ title: '</title><script>"&' }));
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('<title>&lt;/title&gt;&lt;script&gt;&quot;&amp;</title>');
  });

  it('sets the longest side of every shape to the PNG size', () => {
    const sizes = SHAPES.map((shape) => pixelSize(shape, 3000));
    expect(sizes).toEqual([
      { width: 3000, height: 3000 },
      { width: 2400, height: 3000 },
      { width: 2000, height: 3000 },
      { width: 3000, height: 1688 },
    ]);
  });
});
