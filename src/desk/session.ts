import type { Layer } from '../art/geometry.ts';
import type { Doc, TextStyle } from '../doc/types.ts';
import { Editor } from '../editor/editor.ts';
import { type CatalogueFace, type CatalogueFamily, FAMILIES } from '../fonts/catalogue.ts';
import { FontLibrary, fetchFile } from '../fonts/library.ts';
import { joined, LOCAL, readLocalFont } from '../fonts/local.ts';
import { type Evaluated, evaluate, type Resources } from '../scene/evaluate.ts';
import type { SceneNode } from '../scene/types.ts';
import type { Source } from '../studio/sources.ts';
import { ArtStore } from './artwork.ts';
import { PictureStore } from './pictures.ts';

/** Said to a person as it stands. */
export class NotReadyError extends Error {
  override name = 'NotReadyError';
}

/** A sound that can be drawn, and played if it still has its audio. */
export type Sound = Pick<Source, 'name' | 'map'> & {
  url?: string;
  /** The audio itself, for keeping it. */
  file?: Blob;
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
  readonly pictures = new PictureStore();
  /** Fonts that a person brought along, by name. Another list whenever one was added. */
  ownFonts: readonly CatalogueFamily[] = [];
  readonly #files = new Map<CatalogueFace, ArrayBuffer>();
  readonly #outside: Outside;
  readonly #resources: Resources;
  readonly #sounds = new Map<string, Sound>();
  readonly #loading = new Set<string>();
  readonly #failed = new Set<string>();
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
      this.#sounds.set(id, { ...sound, map: here.map });
    }
    this.#refresh();
  }

  /** Tries again to get what could not be had. */
  retry(): void {
    this.library.retry();
    this.#failed.clear();
    this.#want();
  }

  /**
   * How another document would look, for a small picture of it. It waits for
   * the fonts first, because they decide the frame of the artwork. Null when it
   * was given up, or when something it needs cannot be had.
   */
  async sample(doc: Doc, signal: AbortSignal): Promise<Evaluated | null> {
    const drawn = new Map<string, readonly Layer[]>();
    const { library, art } = this;
    const { sound } = this.#resources;
    // The faces are asked for each time: there is another object once a font has arrived.
    const look = () =>
      evaluate(doc, { faces: library.faces, sound, art: (key) => drawn.get(key) ?? art.get(key) });
    const here = new Set(shownStyles(this.editor.shown).map(({ font }) => font));
    // One font can lead to another, and to another frame, but not for ever.
    for (let round = 0; round < 8; round++) {
      const shown = look();
      if (signal.aborted) return null;
      const styles = shownStyles(shown);
      if (styles.some((style) => ['idle', 'loading'].includes(library.state(style)))) {
        await library.load(styles);
        continue;
      }
      // The sheet itself shows the stand-in for a font of its own that is not there.
      if (styles.some((style) => library.state(style) !== 'ready' && !here.has(style.font))) {
        return null;
      }
      if (shown.missing.length === 0) return shown;
      for (const wanted of shown.missing) {
        const layers = await art.sample(wanted, signal);
        if (!layers) return null;
        drawn.set(wanted.key, layers);
      }
    }
    return null;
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
    for (const { kind, detail: id } of shown.notices) {
      if (kind !== 'sound' || !id || this.#gone.has(id)) continue;
      if (this.soundState(id) !== 'absent') continue;
      const coming = this.#outside.fetch(id);
      if (!coming) continue;
      this.#loading.add(id);
      coming.then(
        (sound) => {
          if (sound) return this.addSound(id, sound);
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
    }
  }

  /**
   * The present document with nothing missing, for a file. Whatever arrives can
   * ask for something else: a font moves the frame of an artwork, which then has
   * to be drawn again. So it looks again after each one.
   */
  async complete(signal?: AbortSignal): Promise<{ doc: Doc; shown: Evaluated }> {
    const { editor, library, art } = this;
    if (shownStyles(editor.shown).some((style) => library.state(style) === 'failed')) {
      library.retry();
    }
    let rounds = 0;
    for (;;) {
      signal?.throwIfAborted();
      const { doc, shown } = editor;
      const styles = shownStyles(shown);
      const strange = styles.find((style) => library.state(style) === 'unknown');
      if (strange) {
        const name = strange.font.replace(LOCAL, '');
        throw new NotReadyError(
          `The font ${name} is not here. Add its file under “Browse all fonts”, or choose another font.`,
        );
      }
      const failed = styles.find((style) => library.state(style) === 'failed');
      if (failed) {
        const name = this.family(failed.font)?.name ?? failed.font;
        throw new NotReadyError(
          `The typeface ${name} could not be loaded. Check the connection and try again.`,
        );
      }
      const unset = shown.notices.some(({ kind }) => kind === 'font');
      if (unset || styles.some((style) => ['idle', 'loading'].includes(library.state(style)))) {
        // One font can lead to another, but not for ever.
        if (++rounds > 8) throw new NotReadyError('The words could not be set in their font.');
        await library.load(styles);
        editor.refresh();
        continue;
      }
      const silent = shown.notices.filter(({ kind }) => kind === 'sound');
      if (silent.some(({ detail }) => this.soundState(detail) !== 'loading')) {
        throw new NotReadyError(
          'An artwork has no sound to be drawn from. Load its sound, or hide it.',
        );
      }
      if (shown.missing.some(({ key }) => art.failed(key))) {
        throw new NotReadyError('An artwork could not be drawn. Change one of its settings.');
      }
      if (assetsIn(shown.scene.nodes).some((asset) => !this.pictures.get(asset))) {
        throw new NotReadyError('A picture is missing. Choose it again, or hide it.');
      }
      if (shown.missing.length === 0 && silent.length === 0) return { doc, shown };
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
