import { describe, expect, it, vi } from 'vitest';
import { SHORTEST_PASSAGE } from '../src/art/passage.ts';
import { readDoc } from '../src/doc/read.ts';
import { setRange, setSound } from '../src/editor/sound.ts';
import { setDetail } from '../src/editor/words.ts';
import { isAudio } from '../src/studio/files.ts';
import { keyOf } from '../src/studio/sources.ts';
import { openingDoc } from '../src/studio/start.ts';

const file = { id: 's-1', name: 'night_bus.wav' };
const demo = { id: 'tidewater', name: 'Tidewater' };

describe('another sound', () => {
  it('brings its own words and is drawn whole', () => {
    const start = setRange(openingDoc(), 0.2, 0.4);
    expect(start.details).toMatchObject({ title: 'Ballast', artist: 'Soundprint demo' });
    const next = setSound(start, file);
    expect(next).toMatchObject({ sound: file, range: { from: 0, to: 1 } });
    expect(next.details.title).toBe('night bus');
    expect(next.details.artist).toBeUndefined();
    expect(setSound(next, demo).details).toMatchObject({
      title: 'Tidewater',
      artist: 'Soundprint demo',
    });
    expect(next.objects).toBe(start.objects);
  });

  it('leaves alone what a person wrote', () => {
    const written = setDetail(openingDoc(), 'title', 'My own title');
    const next = setSound({ ...written, name: 'Poster for Ana' }, file);
    expect(next.details.title).toBe('My own title');
    expect(next.details.artist).toBeUndefined();
    expect(next.name).toBe('Poster for Ana');
    const cleared = setSound(setDetail(openingDoc(), 'title', ''), file);
    expect(cleared.details.title).toBeUndefined();
  });

  it('gives a sheet without a sound its first words', () => {
    const { title: _, artist: __, ...details } = openingDoc().details;
    const next = setSound({ ...openingDoc(), name: '', sound: null, details }, file);
    expect(next).toMatchObject({ name: 'night bus', details: { title: 'night bus' } });
  });

  it('changes nothing when it is the same one', () => {
    const doc = setRange(setSound(openingDoc(), file), 0.1, 0.5);
    expect(setSound(doc, { ...file, name: 'renamed.wav' })).toBe(doc);
  });

  it('is still there after the document was saved and opened', () => {
    const doc = setRange(setSound(openingDoc(), file), 0.1, 0.5);
    const read = readDoc(JSON.parse(JSON.stringify(doc)));
    expect(read).toMatchObject({ ok: true, notes: [], doc: { sound: file, range: doc.range } });
  });
});

describe('the passage', () => {
  it.each([
    [0.2, 0.6, 0.2, 0.6],
    [-1, 4, 0, 1],
    [0.5, 0.5, 0.5, 0.5 + SHORTEST_PASSAGE],
    [0.8, 0.3, 0.8, 0.8 + SHORTEST_PASSAGE],
    [1, 1, 1 - SHORTEST_PASSAGE, 1],
  ])('from %f to %f is kept inside the sound', (from, to, first, last) => {
    const { range } = setRange(openingDoc(), from, to);
    expect(range.from).toBeCloseTo(first, 10);
    expect(range.to).toBeCloseTo(last, 10);
  });
});

describe('the name of what is in a file', () => {
  const bytes = (length: number, set: Record<number, number> = {}) => {
    const all = new Uint8Array(length);
    for (const [at, value] of Object.entries(set)) all[Number(at)] = value;
    return new Blob([all]);
  };

  it('is the same for the same content only', async () => {
    const key = await keyOf(bytes(5000, { 7: 1 }));
    expect(key).toMatch(/^s-[0-9a-f]{32}$/);
    expect(await keyOf(bytes(5000, { 7: 1 }))).toBe(key);
    expect(await keyOf(bytes(5000, { 7: 2 }))).not.toBe(key);
    expect(await keyOf(bytes(5001, { 7: 1 }))).not.toBe(key);
  });

  it('tells apart long files that differ only somewhere inside', async () => {
    const changes: Record<number, number>[] = [
      {},
      { 10000000: 1 },
      { 10000001: 1 },
      { 8388608: 1 },
    ];
    const keys = await Promise.all(changes.map((set) => keyOf(bytes(20_000_000, set))));
    expect(new Set(keys).size).toBe(4);
  });

  it('is left out where the browser cannot work it out, and the file still opens', async () => {
    vi.stubGlobal('crypto', {});
    try {
      expect(await keyOf(bytes(10))).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('a file', () => {
  const named = (name: string, type = '') => isAudio(new File([], name, { type }));

  it('counts as a sound by its type or its name', () => {
    expect(named('anything', 'audio/x-m4a')).toBe(true);
    for (const name of ['a.WAV', 'b.mp3', 'c.oga', 'd.opus', 'e.flac', 'f.webm']) {
      expect(named(name), name).toBe(true);
    }
    for (const name of ['wav', 'notes.txt', 'a.wav.zip']) expect(named(name), name).toBe(false);
  });
});
