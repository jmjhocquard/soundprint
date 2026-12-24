import type { SoundMap } from '../audio/soundmap.ts';
import type { Doc } from '../doc/types.ts';
import { Editor } from '../editor/editor.ts';
import { FAMILIES } from '../fonts/catalogue.ts';
import { FontLibrary, fetchFile } from '../fonts/library.ts';
import type { Pictures } from '../output/rasters.ts';
import { type Evaluated, leavesOf } from '../scene/evaluate.ts';
import { ArtStore } from './artwork.ts';

/** Said to a person as it stands. */
export class NotReadyError extends Error {
  override name = 'NotReadyError';
}

/** The open document with everything it is drawn from: fonts, sounds, finished artwork, pictures. */
export class Session {
  readonly library = new FontLibrary(FAMILIES, (path) =>
    fetchFile(`${import.meta.env.BASE_URL}fonts/${path}`),
  );
  readonly art: ArtStore;
  readonly editor: Editor;
  readonly #sounds = new Map<string, SoundMap>();
  readonly pictures: Pictures = () => undefined;
  #waiting = false;

  constructor(doc: Doc) {
    const { library } = this;
    this.art = new ArtStore(() => this.#refresh());
    const { art } = this;
    this.editor = new Editor(doc, {
      get faces() {
        return library.faces;
      },
      sound: (id) => this.#sounds.get(id) ?? null,
      art: (key) => art.get(key),
      earlier: (id) => art.earlier(id),
    });
    library.subscribe(() => this.#refresh());
    this.editor.subscribe(() => this.#want());
  }

  sound(id: string | undefined): SoundMap | null {
    return (id !== undefined && this.#sounds.get(id)) || null;
  }

  addSound(id: string, map: SoundMap): void {
    if (this.#sounds.has(id)) return;
    this.#sounds.set(id, map);
    this.art.addSound(id, map);
    this.#refresh();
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
    this.art.want(this.editor.shown.art.values());
  }

  /**
   * The present document with nothing missing, for a file. Fonts come first,
   * because a new one can move the frame of the artwork.
   */
  async complete(signal?: AbortSignal): Promise<{ doc: Doc; shown: Evaluated }> {
    const { editor, library, art } = this;
    const { doc } = editor;
    const styles = leavesOf(doc.objects).flatMap((leaf) =>
      leaf.kind === 'text' ? [leaf.style] : [],
    );
    await library.load(styles);
    const failed = styles.find((style) => ['failed', 'unknown'].includes(library.state(style)));
    if (failed) {
      throw new NotReadyError(`The typeface “${failed.font}” could not be loaded.`);
    }
    for (;;) {
      signal?.throwIfAborted();
      if (editor.doc !== doc) return this.complete(signal);
      const { shown } = editor;
      if (shown.missing.some(({ key }) => art.failed(key))) {
        throw new NotReadyError('An artwork could not be drawn. Change one of its settings.');
      }
      if (shown.missing.length === 0) return { doc, shown };
      this.#want();
      await new Promise<void>((resolve, reject) => {
        const stop = editor.subscribe(() => {
          stop();
          resolve();
        });
        signal?.addEventListener('abort', () => {
          stop();
          reject(signal.reason);
        });
      });
    }
  }
}
