import { DEMOS, type Demo } from '../audio/demos.ts';
import { fromClassic } from '../doc/classic.ts';
import type { Doc } from '../doc/types.ts';
import { drawScene } from '../output/canvas.ts';
import { PRESETS } from '../sheet/presets.ts';
import { type KeptFile, Store, StoreError, type StoreTrouble } from '../storage/store.ts';
import { openingSettings } from '../studio/settings.ts';
import { keyOf, loadDemo } from '../studio/sources.ts';
import { Keeper, type Notes } from './keeper.ts';
import { PresetShelf } from './presetShelf.ts';
import { Session, type Sound } from './session.ts';

/** What the studio opens with: a finished sheet of the first demo. */
export function openingDoc(): Doc {
  const [demo] = DEMOS as readonly [Demo, ...Demo[]];
  return fromClassic(
    openingSettings(
      { title: demo.title, artist: 'Soundprint demo', note: '' },
      PRESETS[1]?.id ?? '',
    ),
    { id: demo.id, name: demo.title },
  );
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

const LOOK_LONGEST = 520;

/** The open sheet as a small picture, or null while something on it is still on its way. */
async function lookOf(session: Session): Promise<KeptFile | null> {
  const { shown } = session.editor;
  const { scene, missing, notices } = shown;
  if (missing.length > 0) return null;
  if (
    notices.some(({ kind, detail }) => kind === 'sound' && session.soundState(detail) === 'loading')
  )
    return null;
  if (notices.some(({ kind }) => kind === 'font')) return null;
  const scale = LOOK_LONGEST / Math.max(scene.width, scene.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(scene.width * scale));
  canvas.height = Math.max(1, Math.round(scene.height * scale));
  const context = canvas.getContext('2d');
  if (!context) return null;
  drawScene(context, scene, [scale, 0, 0, scale, 0, 0], {
    ground: true,
    pictures: session.pictures.get,
  });
  const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  return file && { type: file.type, bytes: await file.arrayBuffer() };
}

export interface Studio {
  session: Session;
  keeper: Keeper;
  shelf: PresetShelf;
  /** What there is to say about how it opened. */
  rescued: boolean;
}

/** Opens what was open last, or the first sheet. */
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
  const how = await keeper.resume(wanted || null);
  if (how === 'none') await keeper.start(first, { force: true });
  const remember = () => {
    const { state } = keeper.keeping;
    if (state === 'kept') write(notes, LAST, keeper.id);
    // Also before it is written: the page may go away first, and the note it leaves has this name.
    write(mine, HERE, state === 'untouched' ? '' : keeper.id);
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
  void ownFonts(session, store);
  void store?.tidy().catch(() => {});
  return { session, keeper, shelf: new PresetShelf(store), rescued: how === 'rescued' };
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
