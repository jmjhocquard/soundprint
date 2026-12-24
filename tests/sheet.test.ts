import { describe, expect, it } from 'vitest';
import { extract } from '../src/audio/extract.ts';
import { compose, contrast } from '../src/sheet/compose.ts';
import { facts, formatDecibels, formatDuration, shorten } from '../src/sheet/figures.ts';
import { FACES, type Layout } from '../src/sheet/model.ts';
import { FORMATS, type Settings, sheetSize, TEMPLATES, VOICES } from '../src/sheet/options.ts';
import { fitTitle, placeTitle } from '../src/sheet/title.ts';
import { openingSettings } from '../src/studio/settings.ts';
import { loadTestType } from './support/fonts.ts';
import { demoMap, silentMap } from './support/sounds.ts';
import { sine } from './support/wav.ts';

const type = loadTestType();
const WORDS = { title: 'Ballast', artist: 'Soundprint demo', note: 'Drum machine' };
const make = (patch: Partial<Settings> = {}, name = 'take.wav') =>
  compose({ ...openingSettings(WORDS, 'headland'), ...patch }, demoMap('ballast'), name, type);

const numbers = (d: string) => (d.match(/-?[\d.]+/g) ?? []).map(Number);
/** Bounds of everything printed as outlines or boxes. */
function reach({ nodes }: Pick<Layout, 'nodes'>) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number) => {
    [left, right] = [Math.min(left, x), Math.max(right, x)];
    [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
  };
  for (const node of nodes) {
    if (node.kind === 'path') {
      const all = numbers(node.d);
      for (let i = 0; i + 1 < all.length; i += 2) add(all[i] as number, all[i + 1] as number);
    } else if (node.kind === 'rect') {
      add(node.x, node.y);
      add(node.x + node.width, node.y + node.height);
    }
  }
  return { left, top, right, bottom };
}

const TITLES = [
  'A',
  'Ballast',
  'ÉÅŶ gjpqy',
  'The long slow train that never quite arrives at the station',
  'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbau',
];

describe('layouts', () => {
  const cases = TEMPLATES.flatMap(({ id: template }) =>
    FORMATS.map(({ id: format }) => ({ template, format })),
  );

  it.each(cases)('$template at $format keeps every word and the art on the sheet', (option) => {
    for (const landscape of [false, true]) {
      for (const title of ['', ...TITLES]) {
        for (const { id: voice } of VOICES.filter((_, i) => title !== 'A' || i % 3 === 0)) {
          const layout = make({ ...option, landscape, title, voice });
          const { width, height, art } = layout;
          const label = `${landscape} ${voice} ${title}`;
          expect(art.width, label).toBeGreaterThan(width * 0.3);
          expect(art.height, label).toBeGreaterThan(height * 0.25);
          expect(art.x + art.width, label).toBeLessThanOrEqual(width + 0.01);
          expect(art.y + art.height, label).toBeLessThanOrEqual(height + 0.01);
          if (layout.nodes.length === 0) continue;
          const { left, top, right, bottom } = reach(layout);
          expect(Math.min(left, top), label).toBeGreaterThan(0);
          expect(right, label).toBeLessThan(width);
          expect(bottom, label).toBeLessThan(height);
        }
      }
    }
  });

  it('prints words only in the main ink, and in the paper colour on a label', () => {
    for (const { id: template } of TEMPLATES) {
      const { nodes, inks, paper } = make({ template });
      const plates = nodes.filter(({ kind }) => kind === 'rect');
      // A label is a plate of ink on a slightly larger one of bare paper.
      if (plates.length) expect(plates.map(({ fill }) => fill)).toEqual([paper, inks[0]]);
      for (const { kind, fill } of nodes) {
        if (kind !== 'rect') expect(fill).toBe(plates.length ? paper : inks[0]);
      }
    }
  });

  it('leaves an empty title blank and names the file Untitled', () => {
    const blank = make({ title: '   ' });
    expect(blank.title).toBe('Untitled');
    expect(blank.nodes.length).toBeLessThan(make().nodes.length);
  });

  it('prints the measurements only when asked', () => {
    expect(make({ facts: false }).nodes.length).toBeLessThan(make({ facts: true }).nodes.length);
  });

  it('describes the sheet in words', () => {
    expect(make().description).toBe(
      'Strata, Cutouts. Drawn from take.wav, 0:46, stereo, peak \u22121.0 dBFS, RMS \u221215.3 dBFS. Masthead layout.',
    );
  });

  it('changes case without touching the name of the sheet', () => {
    const upper = make({ titleCase: 'upper' });
    expect(upper.title).toBe('Ballast');
    expect(upper.nodes).toEqual(make({ titleCase: 'typed', title: 'BALLAST' }).nodes);
  });

  it('mixes inks darker on light paper and lighter on dark', () => {
    const all = (blend: string) => [blend, blend, blend];
    expect(make({ overprint: true, palette: 'proof' }).blends).toEqual(all('multiply'));
    expect(make({ overprint: true, palette: 'signal' }).blends).toEqual(all('screen'));
    expect(make({ overprint: false, palette: 'signal' }).blends).toEqual(all('normal'));
  });

  it('prints an ink opaque when mixing it with the paper would make it vanish', () => {
    // White on orange, white on brown, near black on dark red.
    expect(make({ overprint: true, palette: 'orange' }).blends[1]).toBe('normal');
    expect(make({ overprint: true, palette: 'kraft' }).blends).toEqual([
      'multiply',
      'normal',
      'multiply',
    ]);
    expect(make({ overprint: true, palette: 'press' }).blends[1]).toBe('normal');
  });

  it('makes sheets of the stated proportions', () => {
    for (const { id, ratio, millimetres } of FORMATS) {
      const { width, height } = sheetSize(id, false);
      expect(height / width).toBeCloseTo(ratio, 6);
      expect(millimetres[1] / millimetres[0]).toBeCloseTo(ratio, 2);
      expect(sheetSize(id, true)).toEqual({ width: height, height: width });
    }
  });
});

describe('typesetter', () => {
  it('adds tracking between glyphs but not after the last', () => {
    const plain = type.line('Tracked', 'mono', 100).width;
    expect(type.line('Tracked', 'mono', 100, 0.1).width).toBeCloseTo(plain + 6 * 10, 6);
  });

  it('mixes the latin and extended files in one line', () => {
    for (const { id } of VOICES) {
      const node = type.line('Żółć été', id, 100).place([1, 0, 0, 1, 0, 0], '#000');
      expect(node.kind, id).toBe('path');
    }
  });

  it('turns outlines a quarter clockwise', () => {
    const node = type.line('I', 'grotesk', 100).place([0, 1, -1, 0, 500, 40], '#000');
    if (node.kind !== 'path') throw new Error('Expected outlines.');
    const { left, right } = reach({ nodes: [node] });
    expect(left).toBeCloseTo(500, 0);
    expect(right).toBeCloseTo(500 + 100 * FACES.grotesk.cap, 0);
  });

  it('falls back to live text for characters the fonts lack', () => {
    const live = make({ title: '夜のバス' }).nodes.filter((node) => node.kind === 'text');
    expect(live).toMatchObject([{ text: '夜のバス', face: 'condensed' }]);
    const artist = make({ artist: 'Ночь' }).nodes.filter((node) => node.kind === 'text');
    expect(artist).toMatchObject([{ text: 'Ночь', face: 'caption' }]);
  });

  it('counts an emoji family as one character', () => {
    const one = type.line('👨‍👩‍👧‍👦', 'grotesk', 100).width;
    expect(one).toBe(type.line('😀', 'grotesk', 100).width);
  });

  it('keeps live text at the width it was measured at', () => {
    const measured = loadTestType(() => ({ width: 3, left: 0, ascent: 1, descent: 0.3 }));
    const node = measured.line('हिन्दी', 'grotesk', 40).place([1, 0, 0, 1, 0, 0], '#000');
    if (node.kind !== 'text') throw new Error('Expected live text.');
    expect(node.width / node.size).toBeCloseTo(3, 6);
  });
});

describe('titles', () => {
  const box = { width: 1000, height: 300, maxLines: 3 };

  it.each(TITLES)('keeps all the ink of "%s" in the box, no line touching the next', (title) => {
    for (const { id } of VOICES) {
      const fitted = fitTitle(type, title, id, box);
      if (!fitted) throw new Error('Expected a title.');
      let above = 0;
      for (const node of placeTitle(fitted, [1, 0, 0, 1, 0, 0], '#000')) {
        const { left, top, right, bottom } = reach({ nodes: [node] });
        expect(left, id).toBeCloseTo(0, 1);
        expect(right, id).toBeLessThanOrEqual(box.width * 1.01);
        expect(top, id).toBeGreaterThanOrEqual(above - 0.1);
        above = bottom;
      }
      expect(above, id).toBeLessThanOrEqual(box.height + 0.1);
    }
  });

  it('fills the height with a short title', () => {
    const size = fitTitle(type, 'H', 'grotesk', box)?.size ?? 0;
    expect((size * FACES.grotesk.cap) / box.height).toBeCloseTo(1, 1);
  });

  it('wraps only when that prints larger', () => {
    const sizes = [1, 2, 3].map(
      (maxLines) =>
        fitTitle(type, 'one two three four five six seven', 'grotesk', { ...box, maxLines })
          ?.size ?? 0,
    );
    expect(sizes[1]).toBeGreaterThan(sizes[0] as number);
    expect(sizes[2]).toBeGreaterThanOrEqual(sizes[1] as number);
  });

  it('has nothing to set for a blank title', () => {
    expect(fitTitle(type, '  ', 'serif', box)).toBeNull();
  });
});

describe('measurements', () => {
  const values = (...args: Parameters<typeof facts>) =>
    Object.fromEntries(facts(...args).map(({ label, value }) => [label, value]));

  it('prints measured values', () => {
    const whole = values(demoMap('ballast'), { from: 0, to: 1 });
    expect(whole).toMatchObject({ Length: '0:46', Channels: 'Stereo', Peak: '\u22121.0 dBFS' });
    expect(whole.Attacks).toBe(String(demoMap('ballast').onsets.length));
    expect(values(silentMap(), { from: 0, to: 1 })).toEqual({
      ...{ Length: '0:01', Channels: 'Mono', Attacks: '0' },
      ...{ Peak: '\u2212inf dBFS', RMS: '\u2212inf dBFS' },
    });
  });

  it('counts only what lies in the passage', () => {
    const part = values(demoMap('ballast'), { from: 0, to: 0.5 });
    expect(part.Passage).toBe('0:00\u20130:23');
    expect(Number(part.Attacks)).toBeLessThan(demoMap('ballast').onsets.length);
  });

  it('measures levels inside the passage only', () => {
    const quiet = sine(2, 44_100, 440, 0.01);
    const loud = sine(2, 44_100, 440, 0.9);
    const map = extract([Float32Array.from([...quiet, ...loud])], 44_100);
    expect(values(map, { from: 0, to: 0.45 })).toMatchObject({
      Peak: '\u221240.0 dBFS',
      RMS: '\u221243.0 dBFS',
    });
    expect(values(map, { from: 0.55, to: 1 })).toMatchObject({
      Peak: '\u22120.9 dBFS',
      RMS: '\u22123.9 dBFS',
    });
    expect(make({ range: { from: 0, to: 0.5 } }).description).not.toBe(make().description);
  });

  it('never prints a negative zero', () => {
    const full = extract([Float32Array.of(0.99999, -0.99999)], 44_100);
    expect(values(full, { from: 0, to: 1 }).Peak).toBe('0.0 dBFS');
    expect(formatDecibels(-0.04)).toBe('0.0');
  });

  it('formats durations and long names', () => {
    expect(formatDuration(59.6)).toBe('1:00');
    expect(formatDuration(600)).toBe('10:00');
    expect(formatDuration(0.1)).toBe('0.100 s');
    expect(shorten('short.wav', 18)).toBe('short.wav');
    expect(shorten('a-very-long-file-name.wav', 18)).toBe('a-very-lo\u2026name.wav');
  });

  it('knows black on white from grey on grey', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 6);
    expect(contrast('#777777', '#777777')).toBe(1);
  });
});
