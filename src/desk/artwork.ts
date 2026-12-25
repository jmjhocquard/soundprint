import { type Layer, pointCount } from '../art/geometry.ts';
import type { SoundMap } from '../audio/soundmap.ts';
import type { ArtWanted, DrawnArt } from '../scene/evaluate.ts';
import { BEHIND, Drawing } from '../studio/drawing.ts';

/** Points kept in memory beyond what the present document shows. About 60 MB. */
const MOST_POINTS = 4_000_000;

interface Kept {
  layers: readonly Layer[];
  size: number;
}

/** Artwork by what it depends on. What is missing is drawn in a worker. */
export class ArtStore {
  readonly #drawing = new Drawing();
  #samples = 0;
  readonly #kept = new Map<string, Kept>();
  readonly #last = new Map<string, DrawnArt>();
  /** Object by object, the key that is being drawn for it. */
  readonly #running = new Map<string, string>();
  readonly #failed = new Set<string>();
  readonly #changed: () => void;
  #needed = new Set<string>();

  constructor(changed: () => void) {
    this.#changed = changed;
  }

  get(key: string): readonly Layer[] | undefined {
    return this.#kept.get(key)?.layers;
  }

  earlier(id: string): DrawnArt | undefined {
    return this.#last.get(id);
  }

  /** Whether an artwork could not be drawn, so that waiting for it is of no use. */
  failed(key: string): boolean {
    return this.#failed.has(key);
  }

  get broken(): boolean {
    return this.#drawing.broken;
  }

  addSound(id: string, map: SoundMap): void {
    // One that was let go can have been the reason why something was not drawn.
    this.#failed.clear();
    this.#drawing.addSound(id, map);
  }

  /** What was drawn from the earlier one is drawn again. */
  replaceSound(id: string, map: SoundMap): void {
    this.#kept.clear();
    this.#failed.clear();
    this.#drawing.addSound(id, map);
  }

  forgetSound(id: string): void {
    this.#drawing.forget(id);
  }

  /** Asks for what a document shows now. Newer wishes for an object replace the ones that wait. */
  want(wanted: Iterable<ArtWanted>): void {
    const list = [...wanted];
    this.#needed = new Set(list.map(({ key }) => key));
    for (const { id, key, sound, request } of list) {
      const known = this.#kept.get(key);
      if (known) {
        // The ones used last are the last to go.
        this.#kept.delete(key);
        this.#kept.set(key, known);
        this.#last.set(id, { layers: known.layers, box: request.box });
        continue;
      }
      if (this.#failed.has(key) || this.#running.get(id) === key) continue;
      this.#running.set(id, key);
      const done = () => {
        if (this.#running.get(id) === key) this.#running.delete(id);
      };
      this.#drawing.draw(id, sound, request).then(
        (layers) => {
          done();
          if (!layers) return;
          this.#kept.set(key, { layers, size: pointCount(layers) });
          this.#last.set(id, { layers, box: request.box });
          this.#tidy();
          this.#changed();
        },
        () => {
          done();
          this.#failed.add(key);
          this.#changed();
        },
      );
    }
  }

  /**
   * Draws something that is not on the sheet, once the sheet has all it needs.
   * With `keep` it is remembered like the rest.
   * Null when it was given up before it began.
   */
  async sample(
    wanted: ArtWanted,
    signal: AbortSignal,
    keep = true,
  ): Promise<readonly Layer[] | null> {
    const { key, sound, request } = wanted;
    const known = this.get(key);
    if (known || signal.aborted) return known ?? null;
    // One for each picture. In a shared one, the next would take the place of the last.
    const lane = `${BEHIND}${this.#samples++}`;
    const stop = () => this.#drawing.drop(lane);
    signal.addEventListener('abort', stop, { once: true });
    try {
      const layers = await this.#drawing.draw(lane, sound, request);
      if (layers && keep) {
        this.#kept.set(key, { layers, size: pointCount(layers) });
        this.#tidy();
      }
      return layers;
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }

  #tidy(): void {
    let total = 0;
    for (const { size } of this.#kept.values()) total += size;
    for (const [key, { size }] of this.#kept) {
      if (total <= MOST_POINTS) return;
      if (this.#needed.has(key)) continue;
      this.#kept.delete(key);
      total -= size;
    }
  }

  close(): void {
    this.#drawing.close();
  }
}
