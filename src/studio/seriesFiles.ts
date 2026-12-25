import type { Doc, TextObject } from '../doc/types.ts';
import { newText } from '../editor/make.ts';
import { sheetOf, sheetsOf } from '../editor/series.ts';
import { cellsFor, placed } from '../output/contact.ts';
import { numbered, zip } from '../output/zip.ts';
import type { Evaluated } from '../scene/evaluate.ts';
import type { Scene } from '../scene/types.ts';
import { FILE_KINDS, type FileOptions, pictureOf, toFile } from './files.ts';
import type { Keeper } from './keeper.ts';
import { slugOf } from './messages.ts';
import { NotReadyError, type Session } from './session.ts';

/** What can be made of a whole series. One sheet that cannot be finished stops all of it. */

export interface Progress {
  signal: AbortSignal;
  /** Before each sheet, how many are done. */
  onStep(done: number, all: number): void;
}

/** Each sheet with nothing missing, one after another. */
async function forEach(
  session: Session,
  pattern: Doc,
  { signal, onStep }: Progress,
  work: (doc: Doc, shown: Evaluated, index: number) => Promise<void> | void,
): Promise<void> {
  const sheets = sheetsOf(pattern);
  // What could not be had before may be there now.
  session.retry();
  for (const [i, sheet] of sheets.entries()) {
    signal.throwIfAborted();
    onStep(i, sheets.length);
    // Lets the count paint before a large drawing blocks the page.
    await new Promise((resolve) => setTimeout(resolve, 10));
    const doc = sheetOf(pattern, sheet);
    try {
      await work(doc, await session.completeOf(doc, signal), i);
    } catch (error) {
      if (!(error instanceof NotReadyError)) throw error;
      throw new NotReadyError(`Sheet ${i + 1}, “${doc.name}”: ${error.message}`);
    }
  }
  signal.throwIfAborted();
}

/** Every sheet as a file, in one archive and in the order of the series. */
export async function seriesZip(
  session: Session,
  pattern: Doc,
  options: FileOptions,
  progress: Progress,
  when = new Date(),
): Promise<Blob> {
  const { get } = session.pictures;
  const files: { stem: string; data: Blob }[] = [];
  const { signal } = progress;
  await forEach(session, pattern, progress, async (doc, { scene }) => {
    const data = await toFile(scene, doc.page.unit, options, get, { signal });
    files.push({ stem: slugOf(doc.name), data });
  });
  const names = numbered(
    files.map(({ stem }) => stem),
    FILE_KINDS[options.kind].ending,
  );
  return zip(
    files.map(({ data }, i) => ({ name: names[i] as string, data })),
    when,
    progress.signal,
  );
}

/** An A3 sheet on its side. */
const BOARD = { width: 420, height: 297, margin: 14, head: 15, gap: 7 };
const WORDS = { font: 'ibm-plex-sans', paper: '#deded9', inks: ['#141614', '#555a56'] };

/** The words of a contact sheet: its name, and under each sheet its number, title and artist. */
export function boardDoc(pattern: Doc, sheets: readonly Doc[]) {
  const { width, height, margin, head, gap } = BOARD;
  const ratio = pattern.page.width / pattern.page.height;
  const room = { width: width - 2 * margin, height: height - 2 * margin - head };
  const size = Math.max(1.4, Math.min(3.2, 14 / Math.sqrt(Math.max(1, sheets.length))));
  const words = size * 3.4;
  const cells = cellsFor(sheets.length, ratio, room, { gap: Math.min(gap, size * 2.2), words });
  const { series: _, ...plain } = pattern;
  const blank: Doc = {
    ...plain,
    page: { width, height, unit: 'mm', format: 'custom', margin, bleed: 0, safe: 0 },
    palette: { id: 'custom', paper: WORDS.paper, inks: WORDS.inks },
    ...{ ground: 'paper', details: {}, sound: null, layout: null, objects: [] },
    guides: { across: [], down: [] },
  };
  const line = (id: string, text: string, x: number, y: number, type: number, room: number) => {
    const plain = newText(blank, x, y, { text, width: room });
    const strong = type > size || id.startsWith('title');
    const object: TextObject = {
      ...plain,
      id,
      place: { ...plain.place, x: x + room / 2, y: y + type / 2, width: room, height: type },
      style: { ...plain.style, font: WORDS.font, axes: { wght: strong ? 600 : 400 }, size: type },
      // One line. What is longer ends in dots.
      sizing: { mode: 'width', lines: 1 },
      fill: strong ? 'ink1' : 'ink2',
    };
    return object;
  };
  const spots = sheets.map((_, i) => {
    const column = i % cells.columns;
    return {
      x: margin + column * cells.across,
      y: margin + head + Math.floor(i / cells.columns) * cells.down,
    };
  });
  const count = sheets.length === 1 ? '1 sheet' : `${sheets.length} sheets`;
  const name = pattern.name || 'Series';
  const objects = [
    line('name', name, margin, margin, 5.6, room.width * 0.75),
    line('count', count, margin, margin + 7.6, 3, room.width * 0.75),
    ...sheets.flatMap((doc, i) => {
      const { x, y } = spots[i] as { x: number; y: number };
      const number = String(i + 1).padStart(2, '0');
      const under = y + cells.height + size * 0.7;
      const { artist = '' } = doc.details;
      const wide = Math.max(cells.width, cells.across - size * 2);
      return [
        line(`title-${i}`, `${number}  ${doc.name}`, x, under, size, wide),
        ...(artist.trim() ? [line(`artist-${i}`, artist, x, under + size * 1.35, size, wide)] : []),
      ];
    }),
  ];
  return { doc: { ...blank, name: `${name}, contact sheet`, objects }, cells, spots };
}

/** All sheets on one, with their numbers and names. */
export async function contactScene(
  session: Session,
  pattern: Doc,
  progress: Progress,
): Promise<Scene> {
  const docs: Doc[] = [];
  const scenes: Scene[] = [];
  await forEach(session, pattern, progress, (doc, { scene }) => {
    docs.push(doc);
    scenes.push(scene);
  });
  const { doc, cells, spots } = boardDoc(pattern, docs);
  const { scene } = await session.completeOf(doc, progress.signal);
  const nodes = scenes.map((one, i) => {
    const { x, y } = spots[i] as { x: number; y: number };
    return placed(one, `sheet-${i + 1}`, x, y, cells.width / one.width);
  });
  return { ...scene, nodes: [...nodes, ...scene.nodes] };
}

/** Keeps every sheet as a document of its own, which no longer follows the series. Gives their ids. */
export async function keepSheets(
  session: Session,
  keeper: Keeper,
  pattern: Doc,
  progress: Progress,
  /** Told after each one that is safely kept. */
  onKept?: (count: number) => void,
): Promise<string[]> {
  const taken = new Map<string, number>();
  const ids: string[] = [];
  await forEach(session, pattern, progress, async (doc, { scene }) => {
    const count = (taken.get(doc.name) ?? 0) + 1;
    taken.set(doc.name, count);
    const name = count > 1 ? `${doc.name} ${count}` : doc.name;
    ids.push(await keeper.add({ ...doc, name }, await pictureOf(scene, session.pictures.get)));
    onKept?.(ids.length);
  });
  return ids;
}
