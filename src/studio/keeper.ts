import { type ReadResult, readDocText } from '../doc/read.ts';
import type { Doc } from '../doc/types.ts';
import {
  type Asset,
  type KeptFile,
  newId,
  type Store,
  StoreError,
  type StoreTrouble,
} from '../storage/store.ts';
import { assetsOf, docFile, type Measured, soundsOf } from './files.ts';
import type { Session } from './session.ts';

/** How safe the open document is. */
export type Keeping =
  /** Nothing was changed yet, so there is nothing to keep. */
  | { state: 'untouched' }
  | { state: 'kept' }
  /** A change is about to be written, or is being written. */
  | { state: 'waiting' }
  | { state: 'failed'; why: StoreTrouble };

/** Larger audio is not kept, only what was measured in it. */
export const MOST_AUDIO = 60_000_000;
/** What a sound takes without its audio. */
const MAP_BYTES = 2_000_000;

/** The parts of `localStorage` that are used. A private window may have none. */
export type Notes = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const RESCUE = 'soundprint-rescue:';
/** Younger ones may belong to a window that is still writing. */
const RESCUE_AGE = 5000;

/** The last state of a document that could not be written before the page went away. */
interface Rescue {
  id: string;
  revision: number | null;
  at: number;
  text: string;
}

export interface KeeperParts {
  session: Session;
  /** Null when this browser keeps nothing. */
  store: Store | null;
  /** Why there is no store. */
  why?: StoreTrouble | undefined;
  notes: Notes | null;
  /** Draws a small picture of the open document. */
  look?: (() => Promise<KeptFile | null>) | undefined;
  /** Milliseconds from a change until it is written, and from the last one until it is drawn. */
  delays?: { write: number; look: number };
  now?: () => number;
}

export type Opened =
  | { ok: true; notes: number }
  | { ok: false; why: 'unsaved' | 'missing' | 'failed' }
  | { ok: false; why: 'unreadable'; reason: Extract<ReadResult, { ok: false }>['reason'] };

/**
 * Keeps the open document in the browser as it changes. A document that
 * nobody has touched is not kept, so looking around leaves nothing behind.
 */
export class Keeper {
  readonly store: Store | null;
  readonly #session: Session;
  readonly #parts: KeeperParts;
  readonly #delays: { write: number; look: number };
  readonly #now: () => number;
  readonly #listeners = new Set<() => void>();
  readonly #splits = new Set<() => void>();
  /** Two windows can have the same document, and each must keep its own note. */
  readonly #note = RESCUE + newId();
  #id = newId();
  #origin: string | null = null;
  /** The last one written. Null as long as the document is not kept. */
  #revision: number | null = null;
  /** What is kept, or what nobody has touched. */
  #safe: Doc;
  #keeping: Keeping = { state: 'untouched' };
  #writeTimer: ReturnType<typeof setTimeout> | undefined;
  #lookTimer: ReturnType<typeof setTimeout> | undefined;
  #writing: Promise<void> | null = null;
  /** Sounds whose measurements have been written since this window opened. */
  readonly #corrected = new Set<string>();
  /** The document that the last small picture shows. */
  #looked: Doc | null = null;

  constructor(parts: KeeperParts) {
    this.#parts = parts;
    this.#session = parts.session;
    this.store = parts.store;
    this.#delays = parts.delays ?? { write: 800, look: 2500 };
    this.#now = parts.now ?? Date.now;
    this.#safe = parts.session.editor.doc;
    parts.session.editor.subscribe(() => this.#changed());
  }

  get id(): string {
    return this.#id;
  }

  /** The kept document that this one was opened from in part, under another name. */
  get origin(): string | null {
    return this.#origin;
  }

  get keeping(): Keeping {
    return this.#keeping;
  }

  /** Whether something would be lost if another document took the place of this one. */
  get unsafe(): boolean {
    return this.#session.editor.doc !== this.#safe;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Told when another window had changed the document, so that this one goes on as its own. */
  onSplit(listener: () => void): () => void {
    this.#splits.add(listener);
    return () => this.#splits.delete(listener);
  }

  /** Writes what is not written yet. True when everything is safe. */
  async flush(): Promise<boolean> {
    // A change can come in while the one before it is being written.
    for (let round = 0; round < 5 && this.unsafe; round++) {
      await this.#write();
      if (this.#keeping.state === 'failed') return false;
    }
    return !this.unsafe;
  }

  /** Opens a kept document. The one that is open is written first; `force` gives it up. */
  async open(id: string, force = false): Promise<Opened> {
    if (!(await this.#leaveSafely(force))) return { ok: false, why: 'unsaved' };
    const { store } = this;
    if (!store) return { ok: false, why: 'missing' };
    try {
      const kept = await store.read(id);
      if (!kept) return { ok: false, why: 'missing' };
      const { head, read } = kept;
      if (!read.ok) return { ok: false, why: 'unreadable', reason: read.reason };
      await this.#restorePictures(read.doc);
      // Somebody can go on working while the pictures are read.
      if (!(await this.#leaveSafely(force))) return { ok: false, why: 'unsaved' };
      // Where something had to be left out, the original stays as it was written.
      if (read.notes.length > 0) this.#take(newId(), null, read.doc, read.doc, id);
      else this.#take(id, head.revision, read.doc, read.doc);
      return { ok: true, notes: read.notes.length };
    } catch {
      return { ok: false, why: 'failed' };
    }
  }

  /**
   * Puts another document in the place of the open one. With `keep` it is
   * written at once, as one from a file; without, only once it is changed.
   * False when the open one could not be written and `force` is not set.
   */
  async start(doc: Doc, { keep = false, force = false } = {}): Promise<boolean> {
    if (!(await this.#leaveSafely(force))) return false;
    // Another object, so that it counts as something that is not written yet.
    this.#take(newId(), null, doc, keep ? { ...doc } : doc);
    if (keep) await this.flush();
    return true;
  }

  /**
   * What was open in this window, or was open last. Whatever the last visit
   * could not write any more is brought back first.
   */
  async resume(id: string | null): Promise<'opened' | 'in-part' | 'rescued' | 'none'> {
    const { store } = this;
    if (!store) return 'none';
    const saved = await this.#rescue(id);
    if (id === null) return 'none';
    const wanted = saved.get(id) ?? id;
    const heads = await store.heads().catch(() => []);
    // Whoever deleted it does not want to see it first thing.
    if (heads.some(({ id, binned }) => id === wanted && binned)) return 'none';
    const opened = await this.open(wanted);
    if (!opened.ok) return 'none';
    if (opened.notes > 0) return 'in-part';
    return saved.has(id) ? 'rescued' : 'opened';
  }

  /** Everything of a kept document that goes into a file. Null when it is not there any more. */
  async fileOf(id: string): Promise<Blob | null> {
    const { store } = this;
    const kept = await store?.read(id);
    if (!store || !kept) return null;
    const { read } = kept;
    if (!read.ok) {
      // It was made with a newer Soundprint, which will know what to do with it.
      const text = await store.text(id);
      return text === undefined ? null : new Blob([text], { type: 'application/json' });
    }
    const { doc } = read;
    const pictures = new Map<string, Blob>();
    for (const key of assetsOf(doc.objects)) {
      const file = await store.picture(key);
      if (file) pictures.set(key, new Blob([file.bytes], { type: file.type }));
    }
    const sounds = new Map<string, Measured>();
    for (const key of soundsOf(doc)) {
      const sound = await store.sound(key);
      if (sound) sounds.set(key, sound);
    }
    return docFile(
      doc,
      (key) => pictures.get(key),
      (key) => sounds.get(key) ?? null,
    );
  }

  /** Keeps another document beside the open one. Its sounds and pictures have to be in the session. */
  async add(doc: Doc, look?: KeptFile | null): Promise<string> {
    const { store } = this;
    if (!store) throw new StoreError(this.#parts.why ?? 'unavailable');
    const id = newId();
    await store.write(id, { doc, after: null, assets: this.#assets(doc), look: look ?? undefined });
    return id;
  }

  /** For the moment a page goes away. Only this much is certain to be done in time. */
  leave(): void {
    if (!this.unsafe || !this.#parts.notes || !this.store) return;
    this.#leaveRescue();
    void this.flush();
  }

  #leaveRescue(): void {
    const text = JSON.stringify(this.#session.editor.doc);
    const rescue: Rescue = { id: this.#id, revision: this.#revision, at: this.#now(), text };
    try {
      this.#parts.notes?.setItem(this.#note, JSON.stringify(rescue));
    } catch {
      // It is too large. The write that is under way may still arrive.
    }
  }

  /** The font file is kept until it is removed, whatever documents use it. */
  async keepFont(file: File, key: string): Promise<boolean> {
    try {
      await this.store?.addFont({ key, name: file.name, bytes: await file.arrayBuffer() });
      return this.store !== null;
    } catch {
      return false;
    }
  }

  /**
   * Writes the open document and draws its picture, until nothing is left to
   * do. False when it could not be written; `force` gives up what is not.
   */
  async #leaveSafely(force: boolean): Promise<boolean> {
    for (let round = 0; round < 5; round++) {
      if (!force && !(await this.flush())) return false;
      await this.#writing;
      await this.portray();
      if (force || !this.unsafe) return true;
    }
    return !this.unsafe;
  }

  #take(
    id: string,
    revision: number | null,
    doc: Doc,
    safe: Doc,
    origin: string | null = null,
  ): void {
    clearTimeout(this.#writeTimer);
    clearTimeout(this.#lookTimer);
    this.#writeTimer = undefined;
    this.#id = id;
    this.#origin = origin;
    this.#revision = revision;
    this.#safe = safe;
    this.#keeping = revision === null ? { state: 'untouched' } : { state: 'kept' };
    this.#session.editor.open(doc);
    this.#session.forgetSounds();
    this.#session.pictures.tidy();
    // Another document can be as safe as the one before it. It is news all the same.
    this.#tell();
  }

  #say(next: Keeping): void {
    const now = this.#keeping;
    if (now.state === next.state && (next.state !== 'failed' || now === next)) return;
    this.#keeping = next;
    this.#tell();
  }

  #tell(): void {
    for (const listener of [...this.#listeners]) listener();
  }

  #changed(): void {
    clearTimeout(this.#lookTimer);
    if (!this.unsafe) {
      // What a hidden page had left behind may be undone by now.
      this.#settleRescue();
      if (this.#revision !== null) {
        this.#say({ state: 'kept' });
        this.#lookTimer = setTimeout(() => void this.portray(), this.#delays.look);
      } else this.#say({ state: 'untouched' });
      return;
    }
    if (!this.store) {
      this.#say({ state: 'failed', why: this.#parts.why ?? 'unavailable' });
      return;
    }
    if (this.#keeping.state !== 'failed') this.#say({ state: 'waiting' });
    // Not put off by every further change, or a long drag would never be written.
    this.#writeTimer ??= setTimeout(() => {
      this.#writeTimer = undefined;
      void this.#write();
    }, this.#delays.write);
  }

  /** One at a time, because each follows the revision before it. */
  async #write(): Promise<void> {
    while (this.#writing) await this.#writing;
    const work = this.#writeNow();
    this.#writing = work;
    await work;
    this.#writing = null;
  }

  async #writeNow(): Promise<void> {
    const { store } = this;
    const { doc } = this.#session.editor;
    if (doc === this.#safe) return;
    if (!store) {
      this.#say({ state: 'failed', why: this.#parts.why ?? 'unavailable' });
      return;
    }
    let id = this.#id;
    try {
      const work = { doc, assets: this.#assets(doc) };
      let head: Awaited<ReturnType<Store['write']>>;
      try {
        head = await store.write(id, { ...work, after: this.#revision });
      } catch (error) {
        if (!(error instanceof StoreError) || error.why !== 'conflict') throw error;
        // Both windows keep their own. Neither is asked to give anything up.
        const other = newId();
        if (this.#id === id) [this.#id, this.#revision] = [other, null];
        id = other;
        head = await store.write(id, { ...work, after: null });
        for (const listener of [...this.#splits]) listener();
      }
      // Another document has taken its place meanwhile, and has a name and a revision of its own.
      if (this.#id !== id) return;
      for (const { key } of work.assets.filter((asset) => 'again' in asset)) {
        this.#corrected.add(key);
      }
      this.#revision = head.revision;
      this.#safe = doc;
      this.#session.keptSounds(
        soundsOf(doc).filter((key) => {
          const sound = this.#session.sound(key);
          return sound && (sound.file ? sound.file.size <= MOST_AUDIO : !sound.url);
        }),
      );
      this.#settleRescue();
      if (!this.unsafe) this.#say({ state: 'kept' });
      else if (this.#keeping.state === 'failed') this.#say({ state: 'waiting' });
      this.#changed();
    } catch (error) {
      if (this.#id !== id) return;
      const why = error instanceof StoreError ? error.why : 'unavailable';
      this.#say({ state: 'failed', why });
    }
  }

  #assets(doc: Doc): Asset[] {
    const { pictures } = this.#session;
    const kept = async (file: Blob): Promise<KeptFile> => ({
      ...{ type: file.type, bytes: await file.arrayBuffer() },
    });
    return [
      ...assetsOf(doc.objects).map((key): Asset => {
        const file = pictures.file(key);
        return {
          ...{ kind: 'picture', key, size: file?.size ?? 0 },
          load: async () => (file ? kept(file) : null),
        };
      }),
      ...soundsOf(doc).map((key): Asset => {
        const sound = this.#session.sound(key);
        const file = sound?.file && sound.file.size <= MOST_AUDIO ? sound.file : undefined;
        return {
          ...{ kind: 'sound', key, size: sound ? MAP_BYTES + (file?.size ?? 0) : 0 },
          ...(sound?.corrected && !this.#corrected.has(key) && { again: true }),
          load: async () => {
            if (!sound) return null;
            const { name, map } = sound;
            return { name, map, ...(file && { audio: await kept(file) }) };
          },
        };
      }),
    ];
  }

  async #restorePictures(doc: Doc): Promise<void> {
    const files: [string, Blob][] = [];
    for (const key of assetsOf(doc.objects)) {
      const kept = await this.store?.picture(key);
      if (kept) files.push([key, new Blob([kept.bytes], { type: kept.type })]);
    }
    await this.#session.pictures.restore(files);
  }

  /** Draws the small picture of the open document, if it does not show it as it is. */
  async portray(): Promise<void> {
    clearTimeout(this.#lookTimer);
    const { look } = this.#parts;
    const [id, revision, doc] = [this.#id, this.#revision, this.#session.editor.doc];
    if (!look || !this.store || revision === null || this.unsafe || this.#looked === doc) return;
    try {
      const picture = await look();
      if (!picture) return;
      await this.store.setLook(id, revision, picture);
      this.#looked = doc;
    } catch {
      // The list shows its name without a picture.
    }
  }

  /**
   * Writes what earlier visits left behind. Says under which name each is now:
   * its own, or another one if the document has gone on elsewhere since.
   */
  async #rescue(mine: string | null): Promise<Map<string, string>> {
    const saved = new Map<string, string>();
    const { notes } = this.#parts;
    if (!notes || !this.store) return saved;
    const keys = Array.from({ length: notes.length }, (_, i) => notes.key(i)).filter(
      (key): key is string => key?.startsWith(RESCUE) ?? false,
    );
    for (const key of keys) {
      const rescue = readRescue(notes.getItem(key));
      if (rescue && rescue.id !== mine && this.#now() - rescue.at < RESCUE_AGE) continue;
      try {
        const now = rescue && (await this.#bringBack(rescue));
        if (now) saved.set(rescue.id, now);
        notes.removeItem(key);
      } catch {
        // There is no room now, or it cannot be read yet. It stays for the next visit.
      }
    }
    return saved;
  }

  async #bringBack({ id, revision, text }: Rescue): Promise<string | null> {
    const store = this.store as Store;
    const read = readDocText(text);
    // A newer Soundprint made it, and will know how to read it.
    if (!read.ok && read.reason === 'newer') throw new StoreError('newer');
    if (!read.ok) return null;
    // It did arrive after all.
    if ((await store.text(id)) === text) return null;
    // Its pictures and sounds are kept already, or were lost with the page.
    const assets = this.#assets(read.doc);
    try {
      await store.write(id, { doc: read.doc, after: revision, assets });
      return id;
    } catch (error) {
      if (!(error instanceof StoreError) || error.why !== 'conflict') throw error;
      const other = newId();
      await store.write(other, { doc: read.doc, after: null, assets });
      return other;
    }
  }

  /** After a write. A note about something newer stays, and follows what is kept now. */
  #settleRescue(): void {
    const { notes } = this.#parts;
    try {
      if (!this.unsafe) notes?.removeItem(this.#note);
      else if (notes?.getItem(this.#note)) this.#leaveRescue();
    } catch {
      // Nothing was kept there either.
    }
  }
}

function readRescue(text: string | null): Rescue | null {
  try {
    const raw = JSON.parse(text ?? '') as Partial<Rescue> | null;
    const { id, revision, at, text: doc } = raw ?? {};
    if (typeof id !== 'string' || typeof at !== 'number' || typeof doc !== 'string') return null;
    if (revision !== null && !Number.isInteger(revision)) return null;
    return { id, revision: revision as number | null, at, text: doc };
  } catch {
    return null;
  }
}
