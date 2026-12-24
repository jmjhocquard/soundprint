import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Layer } from '../src/art/geometry.ts';
import { fromClassic } from '../src/doc/classic.ts';
import { detach } from '../src/doc/detach.ts';
import type { Doc } from '../src/doc/types.ts';
import { type Evaluated, evaluate, type Resources } from '../src/scene/evaluate.ts';
import { at, type Matrix } from '../src/scene/matrix.ts';
import { eachPoint } from '../src/scene/outline.ts';
import type { SceneNode } from '../src/scene/types.ts';
import type { Settings } from '../src/sheet/options.ts';
import { openingSettings } from '../src/studio/settings.ts';
import type { Outline } from '../src/text/engine.ts';
import type { Typefaces } from '../src/text/layout.ts';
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

/** One mark in each ink, so that the scene shows how all three of them mix. */
const THREE_INKS = [0, 1, 2].map(
  (ink): Layer => ({
    kind: 'dots',
    ink,
    points: new Float32Array(2),
    radii: new Float32Array(1),
    times: new Float32Array(1),
  }),
);

type Bounds = [left: number, top: number, right: number, bottom: number];

function boundsOf(outline: Outline, matrix: Matrix, units: number): Bounds {
  const box: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  eachPoint(outline, (x, y) => {
    const [px, py] = at(matrix, x, y).map((value) => value * units) as [number, number];
    box[0] = Math.min(box[0], px);
    box[1] = Math.min(box[1], py);
    box[2] = Math.max(box[2], px);
    box[3] = Math.max(box[3], py);
  });
  return box;
}

/** The letters of a text in the scene, line by line. */
function linesOf(node: SceneNode & { kind: 'path' }, { blocks }: Evaluated): Outline[] {
  let from = 0;
  return (blocks.get(node.id)?.lines ?? []).map(({ glyphs }) => {
    const length = glyphs.reduce((sum, { cut, id }) => sum + cut.outline(id).length, 0);
    from += length;
    return node.outline.slice(from - length, from);
  });
}

const near = (a: readonly number[], b: readonly number[], slack: number) =>
  a.length === b.length && a.every((value, i) => Math.abs(value - (b[i] as number)) <= slack);
const shown = (values: readonly number[]) => values.map((n) => n.toFixed(1)).join(' ');

/** Compares what the scene draws with what 1.1 drew. */
function compare(record: Recorded, doc: Doc, evaluated: Evaluated): string[] {
  const { scene, objects, blocks } = evaluated;
  const units = 3000 / Math.max(scene.width, scene.height);
  const wrong: string[] = [];
  if (!near([scene.width * units, scene.height * units], record.size, ROUNDING)) {
    wrong.push('size');
  }
  // 1.1 cut some long words short too. Anything else is a fault.
  const notices = evaluated.notices.filter(({ kind }) => kind !== 'overflows');
  if (notices.length) wrong.push(JSON.stringify(notices));
  if (evaluated.missing.length) wrong.push('artwork is missing');

  const marks: { mark: Mark; slack: number; what: string }[] = [];
  for (const node of scene.nodes) {
    if (node.kind === 'art') {
      const { x, y, width, height } = node.frame;
      const [left, top, right, bottom] = boundsOf(
        [0, x, y, 1, x + width, y + height],
        node.matrix,
        units,
      );
      const art = [left, top, right - left, bottom - top];
      if (!near(art, record.art, ROUNDING)) wrong.push(`art ${shown(art)} for ${record.art}`);
      const blends = node.inks.map(({ blend }) => blend);
      if (blends.join() !== record.blends.join()) wrong.push(`blends ${blends}`);
      // The noise of Eddies depends on where the frame was.
      const [ax, ay, aw, ah] = record.art as [number, number, number, number];
      const side = Math.min(aw, ah);
      const offset = evaluated.art.get(node.id)?.request.offset;
      if (!offset || !near([offset.x, offset.y], [ax / side, ay / side], 0.2 / side)) {
        wrong.push(`offset ${JSON.stringify(offset)}`);
      }
      continue;
    }
    if (node.kind !== 'path' || node.fill?.type !== 'solid') {
      wrong.push(`${node.id} is a ${node.kind}`);
      continue;
    }
    const { hex } = node.fill;
    const object = objects.get(node.id);
    if (object?.kind !== 'text') {
      const mark: Mark = [hex, ...boundsOf(node.outline, node.matrix, units)];
      marks.push({ mark, slack: ROUNDING, what: node.id });
      continue;
    }
    // 1.1 kerned a few pairs of Gloock that its own tables leave alone in HarfBuzz.
    const kerned = object.role === 'title' && object.style.font === 'gloock';
    const size = blocks.get(node.id)?.size ?? 0;
    for (const [i, line] of linesOf(node, evaluated).entries()) {
      marks.push({
        mark: [hex, ...boundsOf(line, node.matrix, units)],
        slack: ROUNDING + (kerned ? 0.011 * size * units : 0),
        what: `${node.id}, line ${i + 1}`,
      });
    }
  }
  if (scene.ground?.type !== 'solid' || scene.ground.hex !== doc.palette.paper.toLowerCase()) {
    wrong.push('ground');
  }
  // Order says nothing: 1.1 listed captions before or after the title, as each layout liked.
  const left = [...record.nodes];
  for (const { mark, slack, what } of marks) {
    const [fill, ...edges] = mark;
    const found = left.findIndex(
      ([other, ...bounds]) => other.toLowerCase() === fill && near(edges, bounds, slack),
    );
    if (found >= 0) left.splice(found, 1);
    else wrong.push(`${what} at ${fill} ${shown(edges)}`);
  }
  for (const node of left) wrong.push(`nothing at ${node}`);
  return wrong;
}

function check(record: Recorded, faces: Typefaces): string[] {
  const doc = fromClassic(
    {
      ...openingSettings({ title: '', artist: '', note: '' }, record.preset),
      ...WORDS[record.words],
      format: record.format,
      landscape: record.landscape,
    },
    { id: 'ballast', name: '' },
  );
  const resources: Resources = { faces, sound: () => demoMap('ballast'), art: () => THREE_INKS };
  const evaluated = evaluate(doc, resources);
  // Taken out of the layout, everything has to stay where it was.
  const loose = { ...detach(doc, new Set(evaluated.objects.keys()), evaluated), layout: null };
  const again = evaluate(JSON.parse(JSON.stringify(loose)) as Doc, resources);
  return [
    ...compare(record, doc, evaluated),
    ...compare(record, loose, again).map((fault) => `by hand: ${fault}`),
  ];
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
        const found = check(record, faces);
        const page = `${record.format}${record.landscape ? ' landscape' : ''}, ${record.words}`;
        return found.length ? [`${page}: ${found.join(' | ')}`] : [];
      });
    expect(wrong).toEqual([]);
  });
});
