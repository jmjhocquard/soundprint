import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SetText } from '../src/doc/arrange.ts';
import { fromClassic } from '../src/doc/classic.ts';
import { overprint, resolveColour } from '../src/doc/colour.ts';
import { fieldsOf, fillIn } from '../src/doc/fields.ts';
import { arrange } from '../src/doc/layouts.ts';
import type { Paint } from '../src/doc/types.ts';
import { at, matrixOf } from '../src/scene/matrix.ts';
import type { Settings } from '../src/sheet/options.ts';
import { openingSettings } from '../src/studio/settings.ts';
import { pointsOf } from '../src/text/engine.ts';
import { layOutText, type Typefaces } from '../src/text/layout.ts';
import { demoMap } from './support/sounds.ts';
import { classicTypefaces } from './support/typefaces.ts';

type Mark = [fill: string, left: number, top: number, right: number, bottom: number];

interface Recorded {
  preset: string;
  format: Settings['format'];
  landscape: boolean;
  words: 'short' | 'long' | 'none';
  size: [number, number];
  art: number[];
  blends: string[];
  nodes: Mark[];
}

const WORDS: Record<Recorded['words'], Partial<Settings>> = {
  short: { title: 'Ballast', artist: 'Soundprint demo', note: 'Drum machine' },
  long: {
    title: 'The long slow train that never quite arrives at the station',
    artist: 'Orquesta Sinf\u00f3nica Nacional de la Ciudad de M\u00e9xico',
    note: 'Recorded live, second night, remastered edition',
  },
  none: { title: '', artist: '', note: '', facts: false },
};

const recorded = readFileSync(new URL('./fixtures/sheets-1.1.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Recorded);

/** 1.1 rounded its outlines to a hundredth, and the records round that again to a tenth. */
const ROUNDING = 0.05 + 0.005 + 1e-6;

function compare(record: Recorded, faces: Typefaces): string[] {
  const map = demoMap('ballast');
  const settings: Settings = {
    ...openingSettings({ title: '', artist: '', note: '' }, record.preset),
    ...WORDS[record.words],
    format: record.format,
    landscape: record.landscape,
  };
  const doc = fromClassic(settings);
  const { width, height } = doc.page;
  const units = 3000 / Math.max(width, height);
  const fields = fieldsOf(doc.details, map, doc.range);
  const filled = (text: string) => fillIn(text, fields);
  const set: SetText = (object, { text, style, sizing, ...box }) =>
    layOutText(
      { ...box, sizing, text: filled(text ?? object.text), style: { ...object.style, ...style } },
      faces,
    );
  const patches = arrange(doc, doc.objects, set, filled);

  const wrong: string[] = [];
  const near = (a: readonly number[], b: readonly number[], slack: number) =>
    a.length === b.length && a.every((value, i) => Math.abs(value - (b[i] as number)) <= slack);
  if (!near([width * units, height * units], record.size, ROUNDING)) wrong.push('size');

  const marks: { mark: Mark; slack: number; what: string }[] = [];
  for (const object of doc.objects) {
    const patch = patches.get(object.id);
    if (!patch || patch.hidden) continue;
    const { place } = patch;
    const matrix = matrixOf(place);
    const box = [place.x - place.width / 2, place.y - place.height / 2, place.width, place.height];
    if (object.kind === 'art') {
      const scaled = box.map((value) => value * units);
      if (!near(scaled, record.art, ROUNDING)) {
        wrong.push(`art ${scaled.map((n) => n.toFixed(1))} for ${record.art}`);
      }
      const blends = doc.palette.inks.map((ink) =>
        object.overprint ? overprint(ink, doc.palette.paper) : 'normal',
      );
      if (blends.join() !== record.blends.join()) wrong.push(`blends ${blends}`);
      continue;
    }
    if (object.kind !== 'text' && object.kind !== 'shape') continue;
    const paint: Paint = patch.fill ?? object.fill;
    const fill = resolveColour(paint as string, doc.palette).hex;
    if (object.kind === 'shape') {
      const [x, y, w, h] = box as [number, number, number, number];
      const edges = [x, y, x + w, y + h].map((value) => value * units);
      marks.push({ mark: [fill, ...edges] as Mark, slack: ROUNDING, what: object.id });
      continue;
    }
    const { block } = patch;
    if (!block) {
      wrong.push(`${object.id} was not set`);
      continue;
    }
    // 1.1 kerned a few pairs of Gloock that its own tables leave alone in HarfBuzz.
    const kerned = object.role === 'title' && object.style.font === 'gloock';
    for (const line of block.lines) {
      let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const { cut, id, x, y } of line.glyphs) {
        const outline = cut.outline(id);
        for (let i = 0; i < outline.length; ) {
          const points = pointsOf(outline[i++] as number);
          for (let p = 0; p < points; p++) {
            const px = line.x + (x + (outline[i++] as number) / cut.upem) * block.size;
            const py = line.y + (y - (outline[i++] as number) / cut.upem) * block.size;
            const [sx, sy] = at(matrix, px, py);
            left = Math.min(left, sx * units);
            right = Math.max(right, sx * units);
            top = Math.min(top, sy * units);
            bottom = Math.max(bottom, sy * units);
          }
        }
      }
      marks.push({
        mark: [fill, left, top, right, bottom],
        slack: ROUNDING + (kerned ? 0.011 * block.size * units : 0),
        what: `${object.id} "${line.text}"`,
      });
    }
  }
  // Order says nothing: 1.1 listed captions before or after the title, as each layout liked.
  const left = [...record.nodes];
  for (const { mark, slack, what } of marks) {
    const [fill, ...edges] = mark;
    const found = left.findIndex(
      ([other, ...bounds]) => other.toLowerCase() === fill && near(edges, bounds, slack),
    );
    if (found >= 0) left.splice(found, 1);
    else wrong.push(`${what} at ${fill} ${edges.map((n) => n.toFixed(1))}`);
  }
  for (const node of left) wrong.push(`nothing at ${node}`);
  return wrong;
}

describe('a sheet from 1.1', () => {
  let faces: Typefaces;
  beforeAll(async () => {
    faces = await classicTypefaces();
  });

  it('was recorded for every preset and page shape', () => {
    expect(recorded).toHaveLength(759);
  });

  const presets = [...new Set(recorded.map(({ preset }) => preset))];
  it.each(presets)('%s has everything where it was', (preset) => {
    const wrong = recorded
      .filter((record) => record.preset === preset)
      .flatMap((record) => {
        const found = compare(record, faces);
        const page = `${record.format}${record.landscape ? ' landscape' : ''}, ${record.words}`;
        return found.length ? [`${page}: ${found.join(' | ')}`] : [];
      });
    expect(wrong).toEqual([]);
  });
});
