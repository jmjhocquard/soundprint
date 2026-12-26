import { DEMOS, type Demo } from '../audio/demos.ts';
import { fromClassic } from '../doc/classic.ts';
import { NAMED_PALETTES } from '../doc/palettes.ts';
import type { Doc } from '../doc/types.ts';
import { inOrder, PRESETS } from '../editor/presets.ts';
import { type KeptFile, Store, StoreError, type StoreTrouble } from '../storage/store.ts';
import { openingSettings } from '../v1/settings.ts';
import { pictureOf } from './files.ts';
import { Keeper, type Notes } from './keeper.ts';
import {
  clearAddress,
  hasLink,
  inAddress,
  isFollowing,
  ownLink,
  readLink,
  sameInLink,
  setAddress,
} from './links.ts';
import { PresetShelf } from './presetShelf.ts';
import { Session, type Sound } from './session.ts';
import { keyOf, loadDemo } from './sources.ts';

/** What the studio opens with: a finished sheet of the first demo. */
export function openingDoc(): Doc {
  const [demo] = DEMOS as readonly [Demo, ...Demo[]];
  const [headland, sky] = [
    PRESETS.find(({ id }) => id === 'headland'),
    NAMED_PALETTES.find(({ id }) => id === 'oxblood-and-sky'),
  ];
  if (!headland || !sky) throw new RangeError('The first sheet names a preset that is gone.');
  const words = { title: demo.title, artist: 'Soundprint demo', note: '' };
  const plain = fromClassic(openingSettings(words, headland.id), {
    id: demo.id,
    name: demo.title,
  });
  const sheet = headland.apply(plain);
  const { id, paper, inks } = sky;
  const layout = sheet.layout && { ...sheet.layout, artist: 2.2, rules: 2 };
  return { ...sheet, palette: { id, paper, inks }, layout, objects: inOrder(sheet.objects) };
}

/** What this window had open, and what any window had open last. Empty for a sheet nobody touched. */
const HERE = 'soundprint-open';
const LAST = 'soundprint-last';

const storageOf = (kind: 'localStorage' | 'sessionStorage'): Notes | null => {
  try {
    return window[kind];
  } catch {
    // Switched off by the person, or by their browser.
    return null;
  }
};

/** Opens the storage, but does not let a browser that never answers hold up the studio. */
async function openStore(): Promise<{ store: Store | null; why?: StoreTrouble }> {
  const late = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new StoreError('unavailable')), 4000);
  });
  try {
    return { store: await Promise.race([Store.open(), late]) };
  } catch (error) {
    return { store: null, why: error instanceof StoreError ? error.why : 'unavailable' };
  }
}

/** Demos are made again whenever a document names one. Other sounds are here if they were kept. */
function soundFrom(store: Store | null, id: string): Promise<Sound | null> | null {
  const demo = DEMOS.find((item) => item.id === id);
  if (demo) return loadDemo(demo.id, new AbortController().signal);
  if (!store) return null;
  return store.sound(id).then((kept) => {
    if (!kept) return null;
    const { name, map, audio } = kept;
    if (!audio) return { name, map };
    const file = new Blob([audio.bytes], { type: audio.type });
    return { name, map, file, url: URL.createObjectURL(file) };
  });
}

/** The open sheet as a small picture, or null while something on it is still on its way. */
async function lookOf(session: Session): Promise<KeptFile | null> {
  return isDrawn(session) ? pictureOf(session.editor.shown.scene, session.pictures.get) : null;
}

/** Whether nothing on the open sheet is still on its way. */
function isDrawn(session: Session): boolean {
  const { missing, notices } = session.editor.shown;
  return (
    missing.length === 0 &&
    !notices.some(
      ({ kind, detail }) =>
        kind === 'font' || (kind === 'sound' && session.soundState(detail) === 'loading'),
    )
  );
}

const OPENING = 'soundprint-opening';
/** Windows that are opened together, as after a restart, are one try. A page that hangs takes longer. */
const TOGETHER = 3000;

/**
 * Counts how often opening a document has ended the page. A sheet that hangs
 * or breaks the browser would otherwise come back on every visit, and with it
 * nobody could reach the other documents any more.
 */
export class Opening {
  /** It was tried twice and never came to an end. */
  readonly failed: boolean;
  readonly #notes: Notes | null;

  constructor(notes: Notes | null, id: string | null, now = Date.now()) {
    this.#notes = notes;
    const [last, times, at] = (read(notes, OPENING) ?? '').split(' ');
    const tries = id && last === id ? Number(times) || 0 : 0;
    const beside = tries > 0 && Math.abs(now - Number(at)) < TOGETHER;
    this.failed = tries >= 2 && !beside;
    if (!id || this.failed) return;
    if (!beside) write(notes, OPENING, `${id} ${tries + 1} ${now}`);
    this.#excuse();
  }

  /**
   * Closing the page or loading it again says nothing against the document,
   * however early that is. A page that hangs cannot do this.
   */
  #excuse(): void {
    globalThis.addEventListener?.('pagehide', () => this.done(), { once: true });
  }

  /** Ends the count once the sheet is drawn, or has left the page alive for a while. */
  watch(drawn: () => boolean, every = 1000): void {
    this.#excuse();
    let left = 20;
    const timer = setInterval(() => {
      if (!drawn() && left-- > 0) return;
      clearInterval(timer);
      this.done();
    }, every);
  }

  done(): void {
    try {
      this.#notes?.removeItem(OPENING);
    } catch {
      // Nothing was kept there either.
    }
  }
}

/** Lets the next visit begin with the first sheet. The documents stay where they are. */
export function forgetLast(): void {
  write(storageOf('sessionStorage'), HERE, '');
  write(storageOf('localStorage'), LAST, '');
}

export interface Studio {
  session: Session;
  keeper: Keeper;
  shelf: PresetShelf;
  /** What there is to say about how it opened. */
  came: 'rescued' | 'in-part' | 'left-closed' | 'broken-link' | 'newer-link' | null;
}

/** Opens the sheet of a link, what was open last, or the first sheet. */
export async function openStudio(): Promise<Studio> {
  const { store, why } = await openStore();
  const [notes, mine] = [storageOf('localStorage'), storageOf('sessionStorage')];
  const first = openingDoc();
  // Nothing is fetched for a sheet that is about to be replaced.
  const blank: Doc = { ...first, sound: null, layout: null, objects: [] };
  const session: Session = new Session(blank, {
    fetch: (id) => soundFrom(store, id),
    keepFont: async (file) => {
      const key = await keyOf(file);
      await keeper.keepFont(file, key ?? `${file.name} ${file.size}`);
    },
  });
  const keeper: Keeper = new Keeper({ session, store, why, notes, look: () => lookOf(session) });
  const wanted = read(mine, HERE) ?? read(notes, LAST);
  const link = await readLink(window.location.hash);
  const linked = typeof link === 'string' ? null : link;
  // A link to the very document that was open here is no other sheet, only its address.
  const own = linked !== null && !!wanted && ownLink() === wanted;
  const opening = new Opening(notes, linked && !own ? null : wanted);
  const how = await keeper.resume((linked && !own) || opening.failed ? null : wanted || null);
  if (linked && how === 'none') await keeper.start(linked.doc, { force: true });
  else if (how === 'none') await keeper.start(first, { force: true });
  if (linked) setAddress(session.editor.doc);
  // Changed in another window since, or not kept as it was in the link.
  if (own && !sameInLink(session.editor.doc, linked.doc)) clearAddress();
  const remember = () => {
    const { state } = keeper.keeping;
    // From here on the document is another than the one in the address.
    const stale = hasLink(window.location.hash) && !isFollowing();
    if (stale && session.editor.doc !== inAddress()) {
      clearAddress();
    }
    if (state === 'kept') write(notes, LAST, keeper.id);
    // Also before it is written: the page may go away first, and the note it leaves has this name.
    write(mine, HERE, state === 'untouched' ? (keeper.origin ?? '') : keeper.id);
  };
  remember();
  keeper.subscribe(remember);
  // A page can be taken away without another word once it is hidden.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') keeper.leave();
  });
  window.addEventListener('pagehide', () => keeper.leave());
  window.addEventListener('beforeunload', (event) => {
    if (keeper.unsafe && keeper.keeping.state === 'failed') event.preventDefault();
  });
  if (how !== 'none') opening.watch(() => !session.busy);
  else if (!opening.failed) opening.done();
  else {
    // Opened from the list after all, and perhaps without trouble this time.
    const stop = keeper.subscribe(() => {
      if (keeper.id !== wanted) return;
      stop();
      opening.watch(() => !session.busy);
    });
  }
  void ownFonts(session, store);
  void store?.tidy().catch(() => {});
  const came =
    typeof link === 'string'
      ? (`${link}-link` as const)
      : how === 'rescued' || how === 'in-part'
        ? how
        : opening.failed && !linked
          ? 'left-closed'
          : null;
  return { session, keeper, shelf: new PresetShelf(store), came };
}

/** Fonts of earlier visits, one after another, so that the sheet can be used meanwhile. */
async function ownFonts(session: Session, store: Store | null): Promise<void> {
  const fonts = (await store?.fonts().catch(() => [])) ?? [];
  for (const { name, bytes } of fonts) {
    // One that cannot be read any more is as good as not there.
    await session.addFont(new File([bytes], name), true).catch(() => {});
  }
}

const read = (notes: Notes | null, key: string): string | null => {
  try {
    return notes?.getItem(key) ?? null;
  } catch {
    return null;
  }
};
const write = (notes: Notes | null, key: string, value: string): void => {
  try {
    notes?.setItem(key, value);
  } catch {
    // Then the studio opens with its first sheet.
  }
};
