import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Doc } from '../src/doc/types.ts';
import { packSoundMap, readSoundMap, unpackSoundMap } from '../src/storage/sounds.ts';
import { type Asset, BIN_DAYS, newId, Store } from '../src/storage/store.ts';
import { openingDoc } from '../src/studio/start.ts';
import { demoMap } from './support/sounds.ts';

let name: string;
let clock: number;
const now = () => clock;
let store: Store;
beforeEach(async () => {
  name = newId();
  clock = 1_800_000_000_000;
  store = await Store.open(name, now);
});

const doc = (called = 'One'): Doc => ({ ...openingDoc(), name: called });
const bytesOf = (...bytes: number[]) => Uint8Array.from(bytes).buffer;
const picture = (key: string) => {
  const load = vi.fn(async () => ({ type: 'image/png', bytes: bytesOf(1, 2, 3) }));
  return { kind: 'picture', key, size: 3, load } satisfies Asset;
};
const why = (trouble: string) => expect.objectContaining({ why: trouble });
const write = (id: string, one: Doc, after: number | null, assets: Asset[] = []) =>
  store.write(id, { doc: one, after, assets });

describe('keeping documents', () => {
  it('gives back what was written, unchanged', async () => {
    const head = await write('a', doc(), null);
    expect(head).toMatchObject({ id: 'a', name: 'One', revision: 1, made: clock, changed: clock });
    const kept = await store.read('a');
    expect(kept?.read).toEqual({ ok: true, doc: doc(), notes: [] });
    expect(await store.read('b')).toBeNull();
  });

  it('never overwrites what another window wrote', async () => {
    await write('a', doc(), null);
    const other = await Store.open(name, now);
    await other.write('a', { doc: doc('Theirs'), after: 1, assets: [] });
    await expect(write('a', doc('Mine'), 1)).rejects.toEqual(why('conflict'));
    await expect(write('a', doc('Mine'), null)).rejects.toEqual(why('conflict'));
    expect((await store.heads()).map((head) => head.name)).toEqual(['Theirs']);
  });

  it('does not bring back a document that another window removed', async () => {
    await write('a', doc(), null);
    await store.remove(['a']);
    await expect(write('a', doc(), 1)).rejects.toEqual(why('conflict'));
  });

  it('loads what a document uses only once', async () => {
    const one = picture('p-1');
    await write('a', doc(), null, [one]);
    await write('a', doc('Two'), 1, [one]);
    expect(one.load).toHaveBeenCalledTimes(1);
    expect(await store.picture('p-1')).toEqual({ type: 'image/png', bytes: bytesOf(1, 2, 3) });
  });

  it('writes nothing at all when a part of it cannot be had', async () => {
    const lost: Asset = {
      ...{ kind: 'picture', key: 'p-1', size: 1 },
      load: () => Promise.reject<never>(new Error('gone')),
    };
    await expect(write('a', doc(), null, [picture('p-2'), lost])).rejects.toThrow('gone');
    expect(await store.heads()).toEqual([]);
    expect(await store.picture('p-2')).toBeUndefined();
  });

  it('still names a picture that cannot be had, so that a kept copy stays', async () => {
    await write('a', doc(), null, [picture('p-1')]);
    const unknown = (key: string): Asset => ({
      ...{ kind: 'picture', key, size: 0 },
      load: async () => null,
    });
    const head = await write('a', doc(), 1, [unknown('p-1'), unknown('p-9')]);
    expect(head.pictures).toEqual(['p-1', 'p-9']);
    await store.tidy();
    expect(await store.picture('p-1')).toBeDefined();
    expect(await store.picture('p-9')).toBeUndefined();
  });

  it('says when there is no room, and keeps the last version', async () => {
    await write('a', doc(), null);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('No room', 'QuotaExceededError');
    });
    await expect(write('a', doc('Two'), 1)).rejects.toEqual(why('full'));
    put.mockRestore();
    expect((await store.read('a'))?.head).toMatchObject({ name: 'One', revision: 1 });
    expect((await write('a', doc('Two'), 1)).revision).toBe(2);
  });

  it('keeps a small picture until there is a newer one', async () => {
    const look = { type: 'image/png', bytes: bytesOf(9) };
    await write('a', doc(), null);
    await store.setLook('a', 1, look);
    expect((await write('a', doc('Two'), 1)).look).toEqual(look);
    // One that was drawn of an older state comes too late.
    await store.setLook('a', 1, { type: 'image/png', bytes: bytesOf(8) });
    expect((await store.read('a'))?.head).toMatchObject({ look, revision: 2 });
  });
});

describe('looking after documents', () => {
  it('renames and copies, and lists the newest first', async () => {
    await write('a', doc(), null, [picture('p-1')]);
    clock += 1000;
    const copy = await store.copy('a');
    expect(copy).toMatchObject({ name: 'One copy', revision: 1, pictures: ['p-1'], made: clock });
    clock += 1000;
    await store.rename('a', 'Uno');
    expect((await store.heads()).map((head) => head.name)).toEqual(['Uno', 'One copy']);
    const kept = await store.read('a');
    expect(kept?.head.revision).toBe(2);
    expect(kept?.read).toMatchObject({ ok: true, doc: { name: 'Uno' } });
  });

  it('gives back a document from the bin, and empties the bin after a month', async () => {
    await write('a', doc(), null);
    await store.bin('a', true);
    expect((await store.heads())[0]?.binned).toBe(clock);
    await store.bin('a', false);
    expect((await store.heads())[0]).not.toHaveProperty('binned');
    await store.bin('a', true);
    clock += BIN_DAYS * 86_400_000;
    await store.tidy();
    expect(await store.heads()).toHaveLength(1);
    clock += 1;
    await store.tidy();
    expect(await store.heads()).toEqual([]);
  });

  it('removes only what no other document uses', async () => {
    await write('a', doc(), null, [picture('p-1'), picture('p-2')]);
    await write('b', doc(), null, [picture('p-2')]);
    await store.remove(['a']);
    expect(await store.picture('p-1')).toBeUndefined();
    expect(await store.picture('p-2')).toBeDefined();
    // It is written again for a window that still has it, as after an undo.
    const again = picture('p-1');
    await write('b', doc(), 1, [again]);
    expect(again.load).toHaveBeenCalledTimes(1);
    expect(await store.picture('p-1')).toBeDefined();
  });

  it('leaves a document of a newer version as it is', async () => {
    await write('a', doc(), null);
    store.close();
    const raw = await openDB(name);
    const text = JSON.stringify({ ...doc(), version: 999, more: 1 });
    await raw.put('documents', text, 'a');
    raw.close();
    store = await Store.open(name, now);
    expect((await store.read('a'))?.read).toEqual({ ok: false, reason: 'newer' });
    expect(await store.rename('a', 'Other')).toBeNull();
    expect(await store.copy('a')).toBeNull();
    expect(await store.text('a')).toBe(text);
  });
});

describe('opening the storage', () => {
  it('lets a newer Soundprint go on, and says so', async () => {
    const newer = await openDB(name, 2);
    await expect(store.heads()).rejects.toEqual(why('newer'));
    newer.close();
    await expect(Store.open(name, now)).rejects.toEqual(why('newer'));
  });

  it('says when nothing can be kept', async () => {
    const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('Not here', 'SecurityError');
    });
    await expect(Store.open(name, now)).rejects.toEqual(why('unavailable'));
    open.mockRestore();
  });
});

describe('keeping sounds and fonts', () => {
  it('keeps what was measured, with or without the audio', async () => {
    const map = demoMap('ballast');
    const sound: Asset = {
      ...{ kind: 'sound', key: 's-1', size: 1 },
      load: async () => ({ name: 'ballast.wav', map }),
    };
    await write('a', doc(), null, [sound]);
    expect(await store.sound('s-1')).toEqual({ name: 'ballast.wav', map });
    expect(await store.sound('s-2')).toBeNull();
  });

  it('packs a sound into text and back without a difference', () => {
    const map = demoMap('ballast');
    expect(unpackSoundMap(JSON.parse(JSON.stringify(packSoundMap(map))))).toEqual(map);
  });

  it('refuses a sound that is damaged', () => {
    const map = demoMap('ballast');
    const holed = map.spectrum.slice();
    holed[70] = Number.NaN;
    for (const wrong of [
      { spectrum: holed },
      { spectrum: map.spectrum.slice(1) },
      { flux: undefined },
      { sections: [0, 0.6, 0.5, 1] },
      { sections: [0] },
      { onsets: [{ time: 2, strength: 0, pitch: 0, pan: 0 }] },
      { duration: Number.POSITIVE_INFINITY },
      { tempo: { bpm: 0, confidence: 1 } },
      { channels: '2' },
    ]) {
      expect(readSoundMap({ ...map, ...wrong }), Object.keys(wrong)[0]).toBeNull();
    }
    expect(unpackSoundMap({ ...packSoundMap(map), flux: 'AAAA' })).toBeNull();
    expect(unpackSoundMap({ ...packSoundMap(map), flux: '!' })).toBeNull();
    expect(unpackSoundMap(null)).toBeNull();
  });

  it('keeps a font file once', async () => {
    const one = { key: 'z', name: 'Regular.ttf', bytes: bytesOf(1) };
    const two = { key: 'a', name: 'Regular.ttf', bytes: bytesOf(2) };
    await store.addFont(one);
    await store.addFont(one);
    clock += 1;
    await store.addFont(two);
    expect((await store.fonts()).map(({ key }) => key)).toEqual(['z', 'a']);
    await store.removeFont('z');
    expect(await store.fonts()).toEqual([{ ...two, added: clock }]);
  });
});
