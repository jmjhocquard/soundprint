import type { Layer } from '../art/geometry.ts';
import { abortable } from '../audio/abortable.ts';
import { alike } from '../audio/soundmap.ts';
import type { Doc, TextStyle } from '../doc/types.ts';
import { Editor } from '../editor/editor.ts';
import { stillAt } from '../editor/motion.ts';
import { type CatalogueFace, type CatalogueFamily, FAMILIES } from '../fonts/catalogue.ts';
import { FontLibrary, fetchFile } from '../fonts/library.ts';
import { joined, LOCAL, readLocalFont } from '../fonts/local.ts';
import { type Evaluated, evaluate, type Resources } from '../scene/evaluate.ts';
import type { SceneNode } from '../scene/types.ts';
import { ArtStore } from './artwork.ts';
import { assetsOf, soundsOf } from './files.ts';
import { PictureStore } from './pictures.ts';
import type { Source } from './sources.ts';

/** Said to a person as it stands. */
export class NotReadyError extends Error {
  override name = 'NotReadyError';
}

/** A sound that can be drawn, and played if it still has its audio. */
export type Sound = Pick<Source, 'name' | 'map'> & {
  url?: string;
  /** The audio itself, for keeping it. */
  file?: Blob;
  /** What a document had said about it was wrong. */
  corrected?: boolean;
};

export type SoundState = 'ready' | 'loading' | 'failed' | 'absent';

const KNOWN: ReadonlyMap<string, CatalogueFamily> = new Map(
  FAMILIES.map((family) => [family.id, family]),
);

/** What a session needs from outside. Tests put their own in. */
export interface SessionParts {
  library: FontLibrary;
  art: (changed: () => void) => ArtStore;
  /** Fetches a sound by its id. Null for one that only its owner can bring back. */
  fetch(id: string): Promise<Sound | null> | null;
  /** Told of each font file that was added. */
  keepFont?: ((file: File) => void) | undefined;
}

type Outside = Pick<SessionParts, 'fetch' | 'keepFont'>;

const parts = (outside: Outside): SessionParts => ({
  ...outside,
  library: new FontLibrary(FAMILIES, (path) =>
    fetchFile(`${import.meta.env.BASE_URL}fonts/${path}`),
  ),
  art: (changed) => new ArtStore(changed),
});

/** The open document with everything it is drawn from: fonts, sounds, finished artwork, pictures. */
export class Session {
  readonly library: FontLibrary;
  readonly art: ArtStore;
  readonly editor: Editor;
  readonly pictures = new PictureStore(() =>
    this.editor.states.flatMap(({ objects }) => assetsOf(objects)),
  );
  /** Fonts that a person brought along, by name. Another list whenever one was added. */
  ownFonts: readonly CatalogueFamily[] = [];
  readonly #files = new Map<CatalogueFace, ArrayBuffer>();
  readonly #outside: Outside;
  readonly #resources: Resources;
  readonly #sounds = new Map<string, Sound>();
  readonly #loading = new Map<string, Promise<void>>();
  readonly #failed = new Set<string>();
  /** Sounds that came from the store or are kept there, so that it can give them again. */
  readonly #fetched = new Set<string>();
  /** Sounds that were looked for and are not here. */
  readonly #gone = new Set<string>();
  #waiting = false;

  constructor(doc: Doc, from: SessionParts | Outside) {
    const { library, art: makeArt } = 'library' in from ? from : parts(from);
    this.library = library;
    this.#outside = from;
    this.art = makeArt(() => this.#refresh());
    const { art } = this;
    this.#resources = {
      get faces() {
        return library.faces;
      },
      sound: (id) => this.#sounds.get(id)?.map ?? null,
      art: (key) => art.get(key),
      earlier: (id) => art.earlier(id),
    };
    this.editor = new Editor(doc, this.#resources);
    library.subscribe(() => this.#refresh());
    this.editor.subscribe(() => this.#want());
    this.#want();
  }

  /** A family of the library, or one that a person brought along. */
  family(id: string | null): CatalogueFamily | null {
    return KNOWN.get(id ?? '') ?? this.ownFonts.find((own) => own.id === id) ?? null;
  }

  /** The file of a face that is not part of the library. */
  fontFile(face: CatalogueFace): ArrayBuffer | undefined {
    return this.#files.get(face);
  }

  /**
   * Opens a font file, which never leaves this computer. Throws a `FontError`
   * when it is none. `known` when it was kept from an earlier visit.
   */
  async addFont(file: File, known = false): Promise<CatalogueFamily> {
    const { family: read, face, font, bytes } = await readLocalFont(file);
    const family = joined(this.family(read.id) ?? undefined, read);
    this.#files.set(face, bytes);
    this.ownFonts = [...this.ownFonts.filter(({ id }) => id !== family.id), family].sort((a, b) =>
      a.name.localeCompare(b.name, 'en'),
    );
    this.library.add(family, face, font);
    if (!known) this.#outside.keepFont?.(file);
    return family;
  }

  sound(id: string | undefined): Sound | null {
    return (id !== undefined && this.#sounds.get(id)) || null;
  }

  soundState(id: string): SoundState {
    if (this.#sounds.has(id)) return 'ready';
    if (this.#loading.has(id)) return 'loading';
    return this.#failed.has(id) ? 'failed' : 'absent';
  }

  addSound(id: string, sound: Sound): void {
    this.#loading.delete(id);
    this.#failed.delete(id);
    this.#gone.delete(id);
    const here = this.#sounds.get(id);
    if (!here) {
      this.#sounds.set(id, sound);
      this.art.addSound(id, sound.map);
    } else if (!here.url && sound.url) {
      // What was measured was kept without its audio, which has now come back.
      if (alike(here.map, sound.map)) this.#sounds.set(id, { ...sound, map: here.map });
      else {
        // A document can say anything about a sound. The audio itself is right.
        this.#sounds.set(id, { ...sound, corrected: true });
        this.art.replaceSound(id, sound.map);
      }
    }
    this.#refresh();
  }

  /** Told which sounds the browser holds whole, so that they can be had again. */
  keptSounds(ids: Iterable<string>): void {
    for (const id of ids) this.#fetched.add(id);
  }

  /** Lets go of sounds that no state of the document names and that can be had again. */
  forgetSounds(): void {
    const named = new Set(this.editor.states.flatMap(soundsOf));
    for (const id of this.#fetched) {
      if (named.has(id) || !this.#sounds.has(id)) continue;
      const { url } = this.#sounds.get(id) ?? {};
      if (url) URL.revokeObjectURL(url);
      this.#sounds.delete(id);
      this.#fetched.delete(id);
      this.art.forgetSound(id);
    }
  }

  /** Whether something on the open sheet is still on its way. */
  get busy(): boolean {
    const { shown } = this.editor;
    return (
      (!this.art.broken && shown.missing.some(({ key }) => !this.art.failed(key))) ||
      (shown.notices.some(({ kind }) => kind === 'font') && !this.#wordless(shown)) ||
      silentIn(shown).some((id) => this.soundState(id) === 'loading')
    );
  }

  /** What on the open sheet will not come by itself, and whether asking again can help. */
  get trouble(): { text: string; again: boolean } | null {
    const { shown } = this.editor;
    if (shown.missing.length > 0 && this.art.broken) {
      const text = 'The drawing code did not load. Check the connection, then reload the page.';
      return { text, again: false };
    }
    if (shown.missing.some(({ key }) => this.art.failed(key))) {
      const text = 'An artwork could not be drawn. Undo, or change one of its settings.';
      return { text, again: false };
    }
    if (this.#wordless(shown)) {
      const text = 'Fonts could not be loaded, so words are missing. Check the connection.';
      return { text, again: true };
    }
    return this.#lettersLost(shown) ? { text: LETTERS, again: true } : null;
  }

  /** Characters are missing that a font would have which could not be loaded. */
  #lettersLost({ notices }: Evaluated): boolean {
    return this.library.short && notices.some(({ kind }) => kind === 'characters');
  }

  #wordless(shown: Evaluated): boolean {
    return (
      shown.notices.some(({ kind }) => kind === 'font') &&
      shownStyles(shown).some((style) => this.library.lost(style))
    );
  }

  /** Tries again to get what could not be had. */
  retry(): void {
    this.library.retry();
    this.#failed.clear();
    this.#want();
  }

  /** Gets sounds that nothing on the open sheet asks for. It does not say which of them came. */
  async bring(ids: Iterable<string>): Promise<void> {
    await Promise.all([...ids].map((id) => this.#bring(id)));
  }

  /** Once for each sound, however many ask for it. Undefined when there is nothing to wait for. */
  #bring(id: string): Promise<void> | undefined {
    const running = this.#loading.get(id);
    if (running) return running;
    if (!id || this.#gone.has(id) || this.soundState(id) !== 'absent') return undefined;
    const coming = this.#outside.fetch(id);
    if (!coming) return undefined;
    const done = coming.then(
      (sound) => {
        if (sound) {
          if (sound.file) this.#fetched.add(id);
          return this.addSound(id, sound);
        }
        this.#loading.delete(id);
        this.#gone.add(id);
        this.#refresh();
      },
      () => {
        this.#loading.delete(id);
        this.#failed.add(id);
        this.#refresh();
      },
    );
    this.#loading.set(id, done);
    return done;
  }

  /**
   * How another document would look, for a small picture of it. Null when it
   * was given up, or when something it needs cannot be had. An artwork without
   * its sound is left out, as on the sheet itself.
   */
  async sample(doc: Doc, signal: AbortSignal): Promise<Evaluated | null> {
    const here = new Set(shownStyles(this.editor.shown).map(({ font }) => font));
    try {
      return await this.#look(doc, signal, (shown) =>
        // The sheet itself shows the stand-in for a font of its own that is not there.
        shownStyles(shown).some(
          (style) => this.library.state(style) !== 'ready' && !here.has(style.font),
        )
          ? 'It lacks a font.'
          : null,
      );
    } catch (error) {
      if (signal.aborted || error instanceof NotReadyError) return null;
      throw error;
    }
  }

  /**
   * One moment of the document in motion. What is drawn for it is not kept,
   * because there are thousands of them. Null when it was given up.
   */
  async momentOf(doc: Doc, at: number, signal: AbortSignal): Promise<Evaluated | null> {
    try {
      const { from, to } = doc.range;
      const seconds = (this.sound(doc.sound?.id)?.map.duration ?? 0) * (to - from);
      return await this.#look(stillAt(doc, at, seconds), signal, () => null, false);
    } catch (error) {
      if (signal.aborted || error instanceof NotReadyError) return null;
      throw error;
    }
  }

  /**
   * Another document with nothing missing, for a file. Throws a `NotReadyError`
   * that says what is. A film keeps none of its drawings, or they would push out
   * the ones on the screen.
   */
  completeOf(doc: Doc, signal: AbortSignal, keep = true): Promise<Evaluated> {
    return this.#look(
      doc,
      signal,
      (shown) => this.#fontTrouble(shown) ?? this.#soundTrouble(shown) ?? this.#gap(shown),
      keep,
    );
  }

  /**
   * Another document once everything has come that can come. It waits for the
   * fonts first, because they decide the frame of the artwork.
   */
  async #look(
    doc: Doc,
    signal: AbortSignal,
    trouble: (shown: Evaluated) => string | null,
    keep = true,
  ): Promise<Evaluated> {
    const drawn = new Map<string, readonly Layer[]>();
    const { library, art } = this;
    const { sound } = this.#resources;
    // One font can lead to another, and to another frame, but not for ever.
    for (let round = 0; round < 12; round++) {
      signal.throwIfAborted();
      // The faces are asked for each time: there is another object once a font has arrived.
      const shown = evaluate(doc, {
        ...{ faces: library.faces, sound },
        art: (key) => drawn.get(key) ?? art.get(key),
      });
      const styles = shownStyles(shown);
      if (
        library.lending ||
        styles.some((style) => ['idle', 'loading'].includes(library.state(style)))
      ) {
        await abortable(library.load(styles), signal);
        continue;
      }
      const coming = silentIn(shown).flatMap((id) => this.#bring(id) ?? []);
      if (coming.length > 0) {
        await abortable(Promise.all(coming), signal);
        continue;
      }
      const why = trouble(shown);
      if (why) throw new NotReadyError(why);
      if (shown.missing.length === 0) return shown;
      for (const wanted of shown.missing) {
        const layers = await art.sample(wanted, signal, keep).catch(() => null);
        signal.throwIfAborted();
        if (!layers) throw new NotReadyError(UNDRAWN);
        drawn.set(wanted.key, layers);
      }
    }
    throw new NotReadyError(UNSET);
  }

  /** Several things often arrive together. One new picture is enough for all of them. */
  #refresh(): void {
    if (this.#waiting) return;
    this.#waiting = true;
    queueMicrotask(() => {
      this.#waiting = false;
      this.editor.refresh();
    });
  }

  #want(): void {
    const { shown } = this.editor;
    this.art.want(shown.art.values());
    for (const id of silentIn(shown)) void this.#bring(id);
  }

  /** A font of these words that cannot be had. */
  #fontTrouble(shown: Evaluated): string | null {
    const styles = shownStyles(shown);
    const strange = styles.find((style) => this.library.state(style) === 'unknown');
    if (strange) {
      const name = strange.font.replace(LOCAL, '');
      return `The font ${name} is not here. Add its file under “Browse all fonts”, or choose another font.`;
    }
    const failed = styles.find((style) => this.library.state(style) === 'failed');
    if (!failed) return this.#lettersLost(shown) ? LETTERS : null;
    const name = this.family(failed.font)?.name ?? failed.font;
    return `The typeface ${name} could not be loaded. Check the connection and try again.`;
  }

  #soundTrouble(shown: Evaluated): string | null {
    return silentIn(shown).some((id) => this.soundState(id) !== 'loading')
      ? 'An artwork has no sound to be drawn from. Load its sound, or hide it.'
      : null;
  }

  #gap(shown: Evaluated): string | null {
    return assetsIn(shown.scene.nodes).some((asset) => !this.pictures.get(asset))
      ? 'A picture is missing. Choose it again, or hide it.'
      : null;
  }

  /**
   * The present document with nothing missing, for a file. Whatever arrives can
   * ask for something else: a font moves the frame of an artwork, which then has
   * to be drawn again. So it looks again after each one.
   */
  async complete(signal?: AbortSignal): Promise<{ doc: Doc; shown: Evaluated }> {
    const { editor, library, art } = this;
    if (
      this.#lettersLost(editor.shown) ||
      shownStyles(editor.shown).some((style) => library.state(style) === 'failed')
    ) {
      library.retry();
      editor.refresh();
    }
    let rounds = 0;
    for (;;) {
      signal?.throwIfAborted();
      const { doc, shown } = editor;
      const styles = shownStyles(shown);
      const font = this.#fontTrouble(shown);
      if (font) throw new NotReadyError(font);
      const unset = shown.notices.some(({ kind }) => kind === 'font');
      if (
        unset ||
        library.lending ||
        styles.some((style) => ['idle', 'loading'].includes(library.state(style)))
      ) {
        // One font can lead to another, but not for ever.
        if (++rounds > 8) throw new NotReadyError(UNSET);
        await (signal ? abortable(library.load(styles), signal) : library.load(styles));
        editor.refresh();
        continue;
      }
      const silent = this.#soundTrouble(shown);
      if (silent) throw new NotReadyError(silent);
      if (shown.missing.some(({ key }) => art.failed(key))) throw new NotReadyError(UNDRAWN);
      const gap = this.#gap(shown);
      if (gap) throw new NotReadyError(gap);
      if (shown.missing.length === 0 && silentIn(shown).length === 0) return { doc, shown };
      this.#want();
      await this.#change(signal);
    }
  }

  #change(signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const stop = this.editor.subscribe(() => {
        stop();
        signal?.removeEventListener('abort', give);
        resolve();
      });
      const give = () => {
        stop();
        reject(signal?.reason);
      };
      signal?.addEventListener('abort', give, { once: true });
    });
  }
}

const UNSET = 'The words could not be set in their font.';
const LETTERS =
  'Some characters need another font, which could not be loaded. Check the connection and try again.';
const UNDRAWN = 'An artwork could not be drawn. Change one of its settings.';

/** Sounds that an artwork is drawn from and that are not here. Empty for one that was never given any. */
const silentIn = ({ notices }: Evaluated): string[] => [
  ...new Set(notices.flatMap(({ kind, detail }) => (kind === 'sound' ? [detail] : []))),
];

/** Names of the pictures that are printed. */
const assetsIn = (nodes: readonly SceneNode[]): string[] =>
  nodes.flatMap((node) => {
    if (node.kind === 'picture') return [node.asset];
    return node.kind === 'branch' ? assetsIn([...(node.mask ?? []), ...node.children]) : [];
  });

/**
 * Styles of the texts that are printed, as the layout leaves them, and of those
 * it could only leave out because their font is not there.
 */
function shownStyles({ objects, notices }: Evaluated): TextStyle[] {
  const waiting = new Set(notices.flatMap(({ kind, id }) => (kind === 'font' ? [id] : [])));
  return [...objects].flatMap(([id, leaf]) =>
    leaf.kind === 'text' && (!leaf.hidden || waiting.has(id)) ? [leaf.style] : [],
  );
}
