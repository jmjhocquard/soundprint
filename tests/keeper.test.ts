import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Doc, ImageObject } from '../src/doc/types.ts';
import { Editor } from '../src/editor/editor.ts';
import { newImage, newShape } from '../src/editor/make.ts';
import { type KeptFile, newId, Store, StoreError } from '../src/storage/store.ts';
import { Keeper, type KeeperParts, type Notes } from '../src/studio/keeper.ts';
import type { Session, Sound } from '../src/studio/session.ts';
import { Opening, openingDoc } from '../src/studio/start.ts';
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
/** What happens while the pictures of a document are read. */
let meanwhile: () => void | Promise<void>;
let notes: Notes;
const stores: Store[] = [];
const now = () => clock;
beforeEach(() => {
  base = newId();
  clock = 1_800_000_000_000;
  meanwhile = () => {};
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
  /** Sounds that the session was told it can have again. */
  const again: string[] = [];
  const editor = new Editor(first, {
    faces: { cuts: () => [] },
    sound: () => null,
    art: () => undefined,
  });
  const session = {
    editor,
    sound: (id: string) => sounds.get(id) ?? null,
    forgetSounds: () => {},
    keptSounds: (ids: Iterable<string>) => again.push(...ids),
    pictures: {
      tidy: () => {},
      file: (key: string) => files.get(key),
      restore: async (all: Iterable<readonly [string, Blob]>) => {
        for (const [key, file] of all) files.set(key, file);
        await meanwhile();
      },
    },
  } as unknown as Session;
  const keeper = new Keeper({
    ...{ session, store, notes, now },
    // Long enough that nothing is written unless a test asks for it.
    delays: { write: 100_000, look: 100_000 },
    ...more,
  });
  const rename = (name: string) => editor.edit('Rename', (one) => ({ ...one, name }));
  return { keeper, editor, store: store as Store, files, sounds, again, rename };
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

  it('loses nothing that is changed while another one opens', async () => {
    const { keeper, editor, store, rename } = await visit();
    rename('Second');
    await keeper.flush();
    const second = keeper.id;
    await keeper.start(doc('First'));
    rename('First, changed');
    const first = keeper.id;
    meanwhile = () => {
      meanwhile = () => {};
      rename('Typed while opening');
    };
    expect(await keeper.open(second)).toEqual({ ok: true, notes: 0 });
    expect(editor.doc.name).toBe('Second');
    const kept = await store.read(first);
    expect(kept?.read.ok && kept.read.doc.name).toBe('Typed while opening');
  });

  it('goes on beside a document of which something had to be left out', async () => {
    const { keeper, store, rename } = await visit();
    const id = newId();
    const odd = { ...doc('From elsewhere'), surprise: 1 } as Doc;
    await store.write(id, { doc: odd, after: null, assets: [] });
    const text = await store.text(id);
    expect(await keeper.open(id)).toEqual({ ok: true, notes: 1 });
    expect(keeper.origin).toBe(id);
    expect(keeper.keeping).toEqual({ state: 'untouched' });
    rename('Changed here');
    await keeper.flush();
    expect(keeper.id).not.toBe(id);
    expect(await store.text(id)).toBe(text);
    expect(await namesIn(store)).toEqual(['Changed here', 'From elsewhere']);
  });

  it('does not say that a document is kept which could not be opened again', async () => {
    const { keeper, editor, store } = await visit();
    const path = `M0 0${'L10 10'.repeat(30_000)}`;
    const shape = (i: number) => ({
      ...newShape(editor.doc, 'path', {
        ...{ x: 0, y: 0, width: 10, height: 10 },
        ...{ turn: 0, flipX: false, flipY: false },
      }),
      ...{ id: `s${i}`, path },
    });
    editor.edit('Paste', (now) => ({
      ...now,
      objects: Array.from({ length: 50 }, (_, i) => shape(i)),
    }));
    expect(await keeper.flush()).toBe(false);
    expect(keeper.keeping).toEqual({ state: 'failed', why: 'large' });
    expect(await store.heads()).toEqual([]);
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
    expect(one.again).toEqual(['s-1']);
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

  it('keeps the note of a newer change when an older one arrives', async () => {
    const one = await visit();
    one.rename('First');
    await one.keeper.flush();
    one.rename('Second');
    const { write } = one.store;
    let arrive = () => {};
    const held = new Promise<void>((done) => {
      arrive = done;
    });
    // The second change is on its way, the third never gets there.
    const slow = vi.spyOn(one.store, 'write').mockImplementationOnce(async (...what) => {
      await held;
      return write.apply(one.store, what);
    });
    slow.mockReturnValue(new Promise(() => {}));
    void one.keeper.flush();
    one.rename('Third');
    one.keeper.leave();
    arrive();
    await vi.waitFor(() => expect(slow).toHaveBeenCalledTimes(2));
    expect(notes.length).toBe(1);
    const two = await visit();
    expect(await two.keeper.resume(one.keeper.id)).toBe('rescued');
    expect(two.editor.doc.name).toBe('Third');
    // It follows what had arrived, so it is no conflict and makes no second document.
    expect(await namesIn(two.store)).toEqual(['Third']);
  });

  it('forgets a change that was left behind and then undone', async () => {
    const one = await visit();
    one.rename('Good');
    await one.keeper.flush();
    vi.spyOn(one.store, 'write').mockRejectedValue(new StoreError('full'));
    one.rename('Bad idea');
    one.keeper.leave();
    await one.keeper.flush();
    expect(notes.length).toBe(1);
    one.editor.undo();
    expect(one.keeper.keeping).toEqual({ state: 'kept' });
    expect(notes.length).toBe(0);
    one.keeper.leave();
    const two = await visit();
    expect(await two.keeper.resume(one.keeper.id)).toBe('opened');
    expect(two.editor.doc.name).toBe('Good');
  });

  it('does not open a deleted document by itself', async () => {
    const one = await visit();
    one.rename('Private');
    await one.keeper.flush();
    await one.store.bin(one.keeper.id, true);
    const two = await visit();
    expect(await two.keeper.resume(one.keeper.id)).toBe('none');
    expect(two.editor.doc.name).toBe('One');
    // It can still be opened from the list, and is there again once it is put back.
    await one.store.bin(one.keeper.id, false);
    const three = await visit();
    expect(await three.keeper.resume(one.keeper.id)).toBe('opened');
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

  it('keeps a note of a newer version until something can read it', async () => {
    const text = JSON.stringify({ ...doc('Later'), version: 99 });
    notes.setItem(
      'soundprint-rescue:x',
      JSON.stringify({ ...{ id: 'x', at: 1, revision: null }, text }),
    );
    const { keeper, store } = await visit();
    expect(await keeper.resume('x')).toBe('none');
    expect(await store.heads()).toEqual([]);
    expect(notes.length).toBe(1);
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

describe('a document that stops the page', () => {
  it('is left closed after two tries, and only that one', () => {
    let at = 0;
    const next = (id: string | null) => {
      at += 10_000;
      return new Opening(notes, id, at).failed;
    };
    expect(next('a')).toBe(false);
    expect(next('a')).toBe(false);
    expect(next('a')).toBe(true);
    // It stays closed until it was opened without trouble.
    expect(next('a')).toBe(true);
    expect(next(null)).toBe(false);
    expect(next('a')).toBe(true);
    expect(next('b')).toBe(false);
    expect(next('a')).toBe(false);
  });

  it('counts windows that open together as one try', () => {
    for (const at of [0, 200, 400, 600]) expect(new Opening(notes, 'a', at).failed).toBe(false);
    expect(new Opening(notes, 'a', 10_000).failed).toBe(false);
    expect(new Opening(notes, 'a', 20_000).failed).toBe(true);
  });

  it('is not suspected when the page was left or loaded again before it was there', () => {
    const page = new EventTarget();
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
    try {
      for (let at = 0; at < 100_000; at += 10_000) {
        expect(new Opening(notes, 'a', at).failed).toBe(false);
        page.dispatchEvent(new Event('pagehide'));
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is not suspected once it was drawn, or when the page went on for a while', () => {
    vi.useFakeTimers();
    try {
      for (const drawn of [() => true, () => false]) {
        for (let visits = 0; visits < 5; visits++) {
          const opening = new Opening(notes, 'a');
          expect(opening.failed).toBe(false);
          opening.watch(drawn);
          vi.advanceTimersByTime(30_000);
        }
      }
      expect(notes.length).toBe(0);
    } finally {
      vi.useRealTimers();
    }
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
