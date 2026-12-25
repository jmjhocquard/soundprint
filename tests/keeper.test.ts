import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Keeper, type KeeperParts, type Notes } from '../src/desk/keeper.ts';
import type { Session, Sound } from '../src/desk/session.ts';
import { openingDoc } from '../src/desk/start.ts';
import type { Doc, ImageObject } from '../src/doc/types.ts';
import { Editor } from '../src/editor/editor.ts';
import { newImage } from '../src/editor/make.ts';
import { type KeptFile, newId, Store, StoreError } from '../src/storage/store.ts';
import { demoMap } from './support/sounds.ts';

const doc = (name = 'One'): Doc => ({ ...openingDoc(), name, layout: null, objects: [] });

function notesOf(): Notes {
  const all = new Map<string, string>();
  return {
    getItem: (key) => all.get(key) ?? null,
    setItem: (key, value) => void all.set(key, value),
    removeItem: (key) => void all.delete(key),
    key: (i) => [...all.keys()][i] ?? null,
    get length() {
      return all.size;
    },
  };
}

let base: string;
let clock: number;
let notes: Notes;
const stores: Store[] = [];
const now = () => clock;
beforeEach(() => {
  base = newId();
  clock = 1_800_000_000_000;
  notes = notesOf();
});
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  vi.restoreAllMocks();
});

/** A window of the studio. Several can share what is kept. */
async function visit(first = doc(), more: Partial<KeeperParts> = {}) {
  const store = more.store === null ? null : await Store.open(base, now);
  if (store) stores.push(store);
  const files = new Map<string, Blob>();
  const sounds = new Map<string, Sound>();
  const editor = new Editor(first, {
    faces: { cuts: () => [] },
    sound: () => null,
    art: () => undefined,
  });
  const session = {
    editor,
    sound: (id: string) => sounds.get(id) ?? null,
    pictures: {
      file: (key: string) => files.get(key),
      restore: async (key: string, file: Blob) => void files.set(key, file),
    },
  } as unknown as Session;
  const keeper = new Keeper({
    ...{ session, store, notes, now },
    // Long enough that nothing is written unless a test asks for it.
    delays: { write: 100_000, look: 100_000 },
    ...more,
  });
  const rename = (name: string) => editor.edit('Rename', (one) => ({ ...one, name }));
  return { keeper, editor, store: store as Store, files, sounds, rename };
}
const namesIn = async (store: Store) => (await store.heads()).map(({ name }) => name).sort();

describe('keeping the open document', () => {
  it('keeps nothing that nobody has touched', async () => {
    const { keeper, store } = await visit();
    expect(await keeper.flush()).toBe(true);
    expect(keeper.keeping).toEqual({ state: 'untouched' });
    expect(await store.heads()).toEqual([]);
  });

  it('keeps each change, and says so', async () => {
    const { keeper, store, rename } = await visit();
    const seen: string[] = [];
    keeper.subscribe(() => seen.push(keeper.keeping.state));
    rename('Two');
    expect(keeper.unsafe).toBe(true);
    await keeper.flush();
    rename('Three');
    await keeper.flush();
    expect(seen).toEqual(['waiting', 'kept', 'waiting', 'kept']);
    expect(await store.heads()).toMatchObject([{ name: 'Three', revision: 2 }]);
  });

  it('writes by itself, also during a change that does not end', async () => {
    const { store, rename } = await visit(doc(), { delays: { write: 20, look: 100_000 } });
    const until = Date.now() + 200;
    for (let i = 0; Date.now() < until; i++) {
      rename(`Step ${i}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect((await store.heads())[0]?.revision).toBeGreaterThan(1);
  });

  it('opens another document only after this one is written', async () => {
    const { keeper, editor, store, rename } = await visit();
    rename('First');
    await keeper.flush();
    const { id } = keeper;
    rename('First, changed');
    expect(await keeper.start(doc('Second'))).toBe(true);
    expect(editor.doc.name).toBe('Second');
    expect(keeper.keeping.state).toBe('untouched');
    expect(await namesIn(store)).toEqual(['First, changed']);
    expect(await keeper.open(id)).toEqual({ ok: true, notes: 0 });
    expect(editor.doc.name).toBe('First, changed');
    expect(editor.view.steps.undo).toBeNull();
    expect(await keeper.open('gone')).toEqual({ ok: false, why: 'missing' });
    expect(editor.doc.name).toBe('First, changed');
  });

  it('writes a document from a file at once', async () => {
    const { keeper, store } = await visit();
    await keeper.start(doc('From a file'), { keep: true });
    expect(keeper.keeping).toEqual({ state: 'kept' });
    expect(await namesIn(store)).toEqual(['From a file']);
  });

  it('brings back its pictures and what was measured in its sound', async () => {
    const one = await visit();
    const image = newImage(one.editor.doc, 'p-1', { width: 4, height: 3 });
    one.files.set('p-1', new Blob([Uint8Array.of(1, 2, 3)], { type: 'image/png' }));
    const map = demoMap('ballast');
    one.sounds.set('s-1', { name: 'a.wav', map, file: new Blob(['abc'], { type: 'audio/wav' }) });
    one.editor.edit('Add', (now) => ({
      ...now,
      sound: { id: 's-1', name: 'a.wav' },
      objects: [image],
    }));
    await one.keeper.flush();
    const two = await visit();
    expect(await two.keeper.resume(one.keeper.id)).toBe('opened');
    expect((two.editor.doc.objects[0] as ImageObject).asset).toBe('p-1');
    expect(await two.files.get('p-1')?.arrayBuffer()).toEqual(Uint8Array.of(1, 2, 3).buffer);
    const sound = await two.store.sound('s-1');
    expect(sound?.map).toEqual(map);
    expect(sound?.audio?.bytes.byteLength).toBe(3);
    // The file holds what is needed to draw, not the audio.
    const packed = JSON.parse(await ((await two.keeper.fileOf(one.keeper.id)) as Blob).text());
    expect(Object.keys(packed)).toEqual(['document', 'pictures', 'sounds']);
    expect(Object.keys(packed.sounds['s-1'])).toEqual(['name', 'map']);
  });
});

describe('two windows with one document', () => {
  it('keeps the work of both', async () => {
    const one = await visit();
    one.rename('Shared');
    await one.keeper.flush();
    const two = await visit();
    await two.keeper.resume(one.keeper.id);
    const split = vi.fn();
    two.keeper.onSplit(split);
    one.rename('Mine');
    await one.keeper.flush();
    two.rename('Theirs');
    expect(await two.keeper.flush()).toBe(true);
    expect(split).toHaveBeenCalledTimes(1);
    expect(two.keeper.id).not.toBe(one.keeper.id);
    expect(await namesIn(one.store)).toEqual(['Mine', 'Theirs']);
    two.rename('Theirs still');
    await two.keeper.flush();
    expect(split).toHaveBeenCalledTimes(1);
    expect(await namesIn(one.store)).toEqual(['Mine', 'Theirs still']);
  });
});

describe('when nothing can be kept', () => {
  it('gives up a changed document only when it is told to', async () => {
    const { keeper, editor, rename } = await visit(doc(), { store: null, why: 'unavailable' });
    expect(keeper.keeping).toEqual({ state: 'untouched' });
    rename('Two');
    expect(keeper.keeping).toEqual({ state: 'failed', why: 'unavailable' });
    expect(await keeper.start(doc('Other'))).toBe(false);
    expect(await keeper.open('a')).toEqual({ ok: false, why: 'unsaved' });
    expect(editor.doc.name).toBe('Two');
    expect(await keeper.start(doc('Other'), { force: true })).toBe(true);
    expect(editor.doc.name).toBe('Other');
  });

  it('goes on once there is room again', async () => {
    const { keeper, store, rename } = await visit();
    const write = vi.spyOn(store, 'write').mockRejectedValue(new StoreError('full'));
    rename('Two');
    expect(await keeper.flush()).toBe(false);
    expect(keeper.keeping).toEqual({ state: 'failed', why: 'full' });
    write.mockRestore();
    expect(await keeper.flush()).toBe(true);
    expect(keeper.keeping).toEqual({ state: 'kept' });
    expect(await namesIn(store)).toEqual(['Two']);
  });
});

describe('a page that goes away before everything is written', () => {
  /** Leaves a window whose last write never arrives. */
  const cutShort = async (window: Awaited<ReturnType<typeof visit>>) => {
    vi.spyOn(window.store, 'write').mockReturnValue(new Promise(() => {}));
    window.keeper.leave();
  };

  it('has the last change on the next visit', async () => {
    const one = await visit();
    one.rename('Kept');
    await one.keeper.flush();
    one.rename('Last word');
    await cutShort(one);
    const two = await visit();
    expect(await two.keeper.resume(one.keeper.id)).toBe('rescued');
    expect(two.editor.doc.name).toBe('Last word');
    expect(await namesIn(two.store)).toEqual(['Last word']);
    expect(notes.length).toBe(0);
  });

  it('has it also when the document had never been written', async () => {
    const one = await visit();
    one.rename('Only word');
    await cutShort(one);
    const two = await visit();
    expect(await two.keeper.resume(one.keeper.id)).toBe('rescued');
    expect(two.editor.doc.name).toBe('Only word');
  });

  it('does not bring back twice what did arrive', async () => {
    const one = await visit();
    one.rename('Arrived');
    one.keeper.leave();
    const left = notes.getItem(notes.key(0) as string) as string;
    const key = notes.key(0) as string;
    await one.keeper.flush();
    // The page was gone before it could take the note away.
    notes.setItem(key, left);
    const two = await visit();
    expect(await two.keeper.resume(one.keeper.id)).toBe('opened');
    expect(await namesIn(two.store)).toEqual(['Arrived']);
    expect(notes.length).toBe(0);
  });

  it('keeps both when the document went on elsewhere', async () => {
    const one = await visit();
    one.rename('Shared');
    await one.keeper.flush();
    const two = await visit();
    await two.keeper.resume(one.keeper.id);
    one.rename('Cut short');
    await cutShort(one);
    two.rename('Went on');
    await two.keeper.flush();
    clock += 10_000;
    const three = await visit();
    expect(await three.keeper.resume(one.keeper.id)).toBe('rescued');
    expect(three.editor.doc.name).toBe('Cut short');
    expect(await namesIn(three.store)).toEqual(['Cut short', 'Went on']);
  });

  it('leaves alone what another window may still be writing', async () => {
    const one = await visit();
    one.rename('Busy');
    await cutShort(one);
    clock += 1000;
    const two = await visit();
    expect(await two.keeper.resume(null)).toBe('none');
    expect(await two.store.heads()).toEqual([]);
    clock += 10_000;
    await two.keeper.resume(null);
    expect(await namesIn(two.store)).toEqual(['Busy']);
  });

  it('survives a note that is damaged', async () => {
    notes.setItem('soundprint-rescue:x', '{"id":"x","at":1,"revision":null,"text":"{"}');
    notes.setItem('soundprint-rescue:y', 'nonsense');
    const { keeper, store } = await visit();
    expect(await keeper.resume('x')).toBe('none');
    expect(await store.heads()).toEqual([]);
    expect(notes.length).toBe(0);
  });
});

describe('small pictures', () => {
  it('draws one after the last change, and not again for the same sheet', async () => {
    const picture: KeptFile = { type: 'image/png', bytes: Uint8Array.of(7).buffer };
    const look = vi.fn(async () => picture);
    const { keeper, editor, store, rename } = await visit(doc(), {
      ...{ look, delays: { write: 5, look: 20 } },
    });
    rename('Two');
    await vi.waitFor(async () => expect((await store.heads())[0]?.look).toEqual(picture));
    editor.refresh();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(look).toHaveBeenCalledTimes(1);
    expect(keeper.keeping).toEqual({ state: 'kept' });
    expect((await store.heads())[0]?.revision).toBe(1);
  });
});
