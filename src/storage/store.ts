import { type DBSchema, type IDBPDatabase, type IDBPTransaction, openDB } from 'idb';
import type { SoundMap } from '../audio/soundmap.ts';
import { LIMITS, type ReadResult, readDocText } from '../doc/read.ts';
import { DOC_VERSION, type Doc } from '../doc/types.ts';
import { readSoundMap } from './sounds.ts';

/**
 * Documents and what they are drawn from, kept in this browser. Everything a
 * document needs is written together with it or not at all, and nothing that
 * another window has written since is ever overwritten.
 */

export type StoreTrouble =
  /** Another window changed the document since this one read it. */
  | 'conflict'
  /** The browser gives no more room. */
  | 'full'
  /** The document has more in it than can be read back. */
  | 'large'
  /** A newer Soundprint has been here, and has changed how things are kept. */
  | 'newer'
  /** Storage is switched off, or broken. */
  | 'unavailable';

export class StoreError extends Error {
  override name = 'StoreError';
  readonly why: StoreTrouble;
  constructor(why: StoreTrouble, cause?: unknown) {
    super(why, { cause });
    this.why = why;
  }
}

/** Bytes instead of a Blob, which some browsers cannot keep in a private window. */
export interface KeptFile {
  type: string;
  bytes: ArrayBuffer;
}

export interface KeptSound {
  name: string;
  map: SoundMap;
  /** Left out when the file is large. The artwork needs only what was measured. */
  audio?: KeptFile;
}

export interface KeptFont {
  /** Made from what is in it: two fonts can both be called Regular.ttf. */
  key: string;
  /** Name of the file that a person chose. */
  name: string;
  bytes: ArrayBuffer;
  added: number;
}

/** A preset that a person made of a sheet. */
export interface KeptPreset {
  id: string;
  name: string;
  /** The person's own name for a group of them. Empty for none. */
  group: string;
  made: number;
  /** The sheet as JSON, like a document. */
  text: string;
}

/** What is known of a document without reading it. */
export interface Head {
  id: string;
  name: string;
  made: number;
  changed: number;
  /** Goes up by one each time it is written. */
  revision: number;
  /** Of the document's format. */
  version: number;
  /** The document and everything it uses. What two documents share counts for both. */
  bytes: number;
  pictures: readonly string[];
  sounds: readonly string[];
  /** When it was put in the bin. */
  binned?: number;
  /** A small picture of it. */
  look?: KeptFile;
}

/**
 * Something a document uses. It is only loaded when it is not kept yet. Null
 * when it cannot be had: the document still names it, so that a copy which is
 * kept already is not removed.
 */
export type Asset = { key: string; size: number } & (
  | { kind: 'picture'; load(): Promise<KeptFile | null> }
  /** With `again`, what is kept under its name was wrong. */
  | { kind: 'sound'; again?: boolean; load(): Promise<KeptSound | null> }
);

export interface Writing {
  doc: Doc;
  /** The revision this follows. Null for a document that is not kept yet. */
  after: number | null;
  assets: readonly Asset[];
  look?: KeptFile | undefined;
}

interface Tables extends DBSchema {
  heads: { key: string; value: Head };
  documents: { key: string; value: string };
  pictures: { key: string; value: KeptFile };
  sounds: { key: string; value: KeptSound };
  fonts: { key: string; value: KeptFont };
  presets: { key: string; value: KeptPreset };
}
type Table = 'heads' | 'documents' | 'pictures' | 'sounds';
const TABLES: Table[] = ['heads', 'documents', 'pictures', 'sounds'];
const LAYOUT_VERSION = 1;

/** After this long in the bin a document is removed. */
export const BIN_DAYS = 30;

export const newId = (): string =>
  `d-${[...crypto.getRandomValues(new Uint8Array(12))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')}`;

export const nameOf = (doc: Pick<Doc, 'name' | 'details'>): string =>
  doc.name.trim() || doc.details.title?.trim() || 'Untitled';

function troubleOf(error: unknown): StoreError {
  if (error instanceof StoreError) return error;
  const name = error instanceof Error || error instanceof DOMException ? error.name : '';
  if (name === 'QuotaExceededError') return new StoreError('full', error);
  if (name === 'VersionError') return new StoreError('newer', error);
  return new StoreError('unavailable', error);
}

export class Store {
  readonly #db: IDBPDatabase<Tables>;
  readonly #now: () => number;
  #closed: StoreTrouble | null = null;

  private constructor(db: IDBPDatabase<Tables>, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  /** Throws a `StoreError` when nothing can be kept here. */
  static async open(name = 'soundprint', now = Date.now): Promise<Store> {
    let store: Store | null = null;
    try {
      const db = await openDB<Tables>(name, LAYOUT_VERSION, {
        upgrade(fresh, from) {
          if (from < 1) {
            fresh.createObjectStore('heads', { keyPath: 'id' });
            fresh.createObjectStore('fonts', { keyPath: 'key' });
            fresh.createObjectStore('presets', { keyPath: 'id' });
            for (const table of ['documents', 'pictures', 'sounds'] as const) {
              fresh.createObjectStore(table);
            }
          }
        },
        // A newer Soundprint in another window waits for this one to let go.
        blocking() {
          store?.close('newer');
        },
        terminated() {
          store?.close('unavailable');
        },
      });
      store = new Store(db, now);
      return store;
    } catch (error) {
      throw troubleOf(error);
    }
  }

  close(why: StoreTrouble = 'unavailable'): void {
    if (this.#closed) return;
    this.#closed = why;
    this.#db.close();
  }

  /** Newest first, with those in the bin. */
  async heads(): Promise<Head[]> {
    const all = await this.#run(() => this.#db.getAll('heads'));
    return all.sort((a, b) => b.changed - a.changed);
  }

  async read(id: string): Promise<{ head: Head; read: ReadResult } | null> {
    return this.#run(async () => {
      const tx = this.#db.transaction(['heads', 'documents']);
      const [head, text] = await Promise.all([
        tx.objectStore('heads').get(id),
        tx.objectStore('documents').get(id),
      ]);
      await tx.done;
      return head && text !== undefined ? { head, read: readDocText(text) } : null;
    });
  }

  /** The document as it was written, also when this version cannot read it. */
  text(id: string): Promise<string | undefined> {
    return this.#run(() => this.#db.get('documents', id));
  }

  /** Writes a document with everything it uses. Throws `conflict` when `after` is not the last one. */
  async write(id: string, { doc, after, assets, look }: Writing): Promise<Head> {
    const text = JSON.stringify(doc);
    if (text.length > LIMITS.json) throw new StoreError('large');
    const again = (asset: Asset) => asset.kind === 'sound' && asset.again === true;
    const loaded = new Map<string, KeptFile | KeptSound | null>();
    // What is there already is not read again. Another window may remove it meanwhile.
    for (let round = 0; ; round++) {
      const head = await this.#change(async (tx) => {
        const heads = tx.objectStore('heads');
        const known = await heads.get(id);
        if ((known?.revision ?? null) !== after) throw new StoreError('conflict');
        const kept = await Promise.all(
          assets.map(({ kind, key }) => tx.objectStore(`${kind}s`).getKey(key)),
        );
        const wanting = (asset: Asset, i: number) => kept[i] === undefined || again(asset);
        if (assets.some((asset, i) => wanting(asset, i) && !loaded.has(asset.key))) return null;
        const now = this.#now();
        const next: Head = {
          ...{ id, name: nameOf(doc), made: known?.made ?? now, changed: now },
          ...{ revision: (after ?? 0) + 1, version: doc.version },
          bytes: text.length + assets.reduce((sum, { size }) => sum + size, 0),
          pictures: assets.flatMap(({ kind, key }) => (kind === 'picture' ? [key] : [])),
          sounds: assets.flatMap(({ kind, key }) => (kind === 'sound' ? [key] : [])),
        };
        const picture = look ?? known?.look;
        if (picture) next.look = picture;
        const puts = assets.flatMap((asset, i): Promise<unknown>[] => {
          const value = loaded.get(asset.key);
          if (!wanting(asset, i) || !value) return [];
          return asset.kind === 'picture'
            ? [tx.objectStore('pictures').put(value as KeptFile, asset.key)]
            : [tx.objectStore('sounds').put(value as KeptSound, asset.key)];
        });
        await Promise.all([...puts, heads.put(next), tx.objectStore('documents').put(text, id)]);
        return next;
      });
      if (head) return head;
      if (round > 3) throw new StoreError('unavailable');
      const here = await this.#run(() =>
        Promise.all(assets.map(({ kind, key }) => this.#db.getKey(`${kind}s`, key))),
      );
      for (const [i, asset] of assets.entries()) {
        if ((here[i] === undefined || again(asset)) && !loaded.has(asset.key)) {
          loaded.set(asset.key, await asset.load());
        }
      }
    }
  }

  /** A small picture of a document. It is no change to it. */
  async setLook(id: string, revision: number, look: KeptFile): Promise<void> {
    await this.#change(async (tx) => {
      const heads = tx.objectStore('heads');
      const head = await heads.get(id);
      if (head?.revision === revision) await heads.put({ ...head, look });
    });
  }

  /** Gives a document another name. One of a newer version is left as it is. */
  async rename(id: string, name: string): Promise<Head | null> {
    return this.#change(async (tx) => {
      const [head, text] = await both(tx, id);
      if (!head || text === undefined) return null;
      const read = readDocText(text);
      if (!read.ok) return null;
      const doc = { ...read.doc, name };
      const next = {
        ...{ ...head, name: nameOf(doc), version: DOC_VERSION },
        ...{ changed: this.#now(), revision: head.revision + 1 },
      };
      await Promise.all([
        tx.objectStore('heads').put(next),
        tx.objectStore('documents').put(JSON.stringify(doc), id),
      ]);
      return next;
    });
  }

  async copy(id: string): Promise<Head | null> {
    return this.#change(async (tx) => {
      const [head, text] = await both(tx, id);
      if (!head || text === undefined) return null;
      const read = readDocText(text);
      if (!read.ok) return null;
      const doc = { ...read.doc, name: `${head.name} copy` };
      const { binned: _, ...rest } = head;
      const now = this.#now();
      const next: Head = {
        ...{ ...rest, id: newId(), name: doc.name },
        ...{ made: now, changed: now, revision: 1, version: DOC_VERSION },
      };
      await Promise.all([
        tx.objectStore('heads').put(next),
        tx.objectStore('documents').put(JSON.stringify(doc), next.id),
      ]);
      return next;
    });
  }

  /** Puts a document in the bin, or takes it out again. */
  async bin(id: string, away: boolean): Promise<void> {
    await this.#change(async (tx) => {
      const heads = tx.objectStore('heads');
      const head = await heads.get(id);
      if (!head) return;
      const { binned: _, ...rest } = head;
      await heads.put(away ? { ...rest, binned: this.#now() } : rest);
    });
  }

  /** Removes a document for good, and what no other one uses. */
  async remove(ids: readonly string[]): Promise<void> {
    await this.#change(async (tx) => {
      await Promise.all(
        ids.flatMap((id) => [
          tx.objectStore('heads').delete(id),
          tx.objectStore('documents').delete(id),
        ]),
      );
      await sweep(tx);
    });
  }

  /** Empties the bin of what has been in it for long, and removes what nothing uses. */
  async tidy(): Promise<void> {
    const before = this.#now() - BIN_DAYS * 86_400_000;
    const old = (await this.heads()).filter(({ binned }) => binned && binned < before);
    await this.remove(old.map(({ id }) => id));
  }

  picture(key: string): Promise<KeptFile | undefined> {
    return this.#run(() => this.#db.get('pictures', key));
  }

  /** A sound with everything checked, or null when it is not here or is damaged. */
  async sound(key: string): Promise<KeptSound | null> {
    const kept = await this.#run(() => this.#db.get('sounds', key));
    const map = readSoundMap(kept?.map);
    return kept && map ? { ...kept, map } : null;
  }

  /** In the order they were added, so that a later cut takes the place of an earlier one. */
  async fonts(): Promise<KeptFont[]> {
    const all = await this.#run(() => this.#db.getAll('fonts'));
    return all.sort((a, b) => a.added - b.added);
  }

  async addFont(font: Omit<KeptFont, 'added'>): Promise<void> {
    await this.#run(() => this.#db.put('fonts', { ...font, added: this.#now() }));
  }

  async removeFont(key: string): Promise<void> {
    await this.#run(() => this.#db.delete('fonts', key));
  }

  presets(): Promise<KeptPreset[]> {
    return this.#run(() => this.#db.getAll('presets'));
  }

  async putPresets(presets: readonly KeptPreset[]): Promise<void> {
    await this.#run(async () => {
      const tx = this.#db.transaction('presets', 'readwrite');
      await Promise.all([...presets.map((one) => tx.store.put(one)), tx.done]);
    });
  }

  async removePreset(id: string): Promise<void> {
    await this.#run(() => this.#db.delete('presets', id));
  }

  async #run<T>(work: () => Promise<T>): Promise<T> {
    if (this.#closed) throw new StoreError(this.#closed);
    try {
      return await work();
    } catch (error) {
      // A connection that was closed meanwhile fails with an error that says less.
      throw this.#closed ? new StoreError(this.#closed, error) : troubleOf(error);
    }
  }

  /** All of it is written, or nothing. */
  #change<T>(work: (tx: Change) => Promise<T>): Promise<T> {
    return this.#run(async () => {
      const tx = this.#db.transaction(TABLES, 'readwrite');
      // Without this, a write that fails would also be reported as an error nobody caught.
      tx.done.catch(() => {});
      try {
        const result = await work(tx);
        await tx.done;
        return result;
      } catch (error) {
        try {
          tx.abort();
        } catch {
          // It has ended by itself. A lack of room shows only in how it ended.
          if (tx.error) throw tx.error;
        }
        throw error;
      }
    });
  }
}

type Change = IDBPTransaction<Tables, Table[], 'readwrite'>;

const both = (tx: Change, id: string) =>
  Promise.all([tx.objectStore('heads').get(id), tx.objectStore('documents').get(id)]);

async function sweep(tx: Change): Promise<void> {
  const heads = await tx.objectStore('heads').getAll();
  for (const table of ['pictures', 'sounds'] as const) {
    const used = new Set(heads.flatMap((head) => head[table]));
    const store = tx.objectStore(table);
    const keys = await store.getAllKeys();
    await Promise.all(keys.filter((key) => !used.has(key)).map((key) => store.delete(key)));
  }
}
