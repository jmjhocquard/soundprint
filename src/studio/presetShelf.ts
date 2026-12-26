import { readDocText } from '../doc/read.ts';
import type { Doc } from '../doc/types.ts';
import { asPreset, type OwnPreset, presetFrom, readPresets } from '../editor/ownPresets.ts';
import type { Preset, PresetGroup } from '../editor/presets.ts';
import { type KeptPreset, newId, type Store } from '../storage/store.ts';

/** The group of those that are in none. */
export const MINE = 'My presets';

/**
 * The presets that a person made. They belong to the person and not to a
 * document. Without storage they last until the page closes.
 */
export class PresetShelf {
  readonly #store: Store | null;
  readonly #listeners = new Set<() => void>();
  #all: readonly OwnPreset[] = [];
  #groups: readonly PresetGroup[] | null = null;
  #seen = new Map<OwnPreset, Preset>();
  /** Whether what is here is kept as well. */
  kept: boolean;

  constructor(store: Store | null) {
    this.#store = store;
    this.kept = store !== null;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  get all(): readonly OwnPreset[] {
    return this.#all;
  }

  /** As the browser shows them: by group, those in none first, the newest first in each. */
  readonly groups = (): readonly PresetGroup[] => {
    if (this.#groups) return this.#groups;
    const names = [...new Set(this.#all.map(({ group }) => group))].sort((a, b) =>
      a.localeCompare(b, 'en'),
    );
    this.#groups = names.map((group) => ({
      id: `own:${group}`,
      name: group || MINE,
      says: this.kept ? 'Kept in this browser.' : 'They last until this page closes.',
      presets: this.#all.filter((one) => one.group === group).map((one) => this.#presetOf(one)),
    }));
    return this.#groups;
  };

  /** Reads what is kept. Another window may have added some since. */
  async load(): Promise<void> {
    if (!this.#store || !this.kept) return;
    try {
      const rows = await this.#store.presets();
      const before = new Map(this.#all.map((one) => [one.id, one]));
      this.#set(
        rows.flatMap((row) => {
          const known = before.get(row.id);
          if (known && known.name === row.name && known.group === row.group) return [known];
          const read = readDocText(row.text);
          if (!read.ok) return [];
          const { id, name, group, made } = row;
          return [{ id, name, group, made, doc: read.doc }];
        }),
      );
    } catch {
      this.kept = false;
      this.#set(this.#all);
    }
  }

  async make(doc: Doc, name: string): Promise<OwnPreset> {
    const [made] = await this.add([{ name, group: '', doc: presetFrom(doc, name) }]);
    return made as OwnPreset;
  }

  async add(list: readonly Pick<OwnPreset, 'name' | 'group' | 'doc'>[]): Promise<OwnPreset[]> {
    const now = Date.now();
    // The first in a file is to stay the first.
    const fresh = list.map((one, i) => ({ ...one, id: newId(), made: now + list.length - i }));
    await this.#keep(fresh);
    this.#set([...this.#all, ...fresh]);
    return fresh;
  }

  /** From a file. `partly` is how many of them could not be read whole. */
  async bring(text: string): Promise<{ presets: OwnPreset[]; partly: number }> {
    const read = readPresets(text);
    const presets = await this.add(read.map(({ partly: _, ...one }) => one));
    return { presets, partly: read.filter(({ partly }) => partly).length };
  }

  async change(id: string, change: Partial<Pick<OwnPreset, 'name' | 'group'>>): Promise<void> {
    const one = this.#all.find((own) => own.id === id);
    if (!one) return;
    const next = { ...one, ...change };
    await this.#keep([next]);
    this.#set(this.#all.map((own) => (own === one ? next : own)));
  }

  async remove(id: string): Promise<OwnPreset | null> {
    const one = this.#all.find((own) => own.id === id);
    if (!one) return null;
    this.#set(this.#all.filter((own) => own !== one));
    try {
      if (this.kept) await this.#store?.removePreset(id);
    } catch {
      this.kept = false;
    }
    return one;
  }

  /** Puts one back that was removed. */
  async restore(one: OwnPreset): Promise<void> {
    await this.#keep([one]);
    this.#set([...this.#all, one]);
  }

  async #keep(presets: readonly OwnPreset[]): Promise<void> {
    if (!this.#store || !this.kept) return;
    const rows = presets.map(
      ({ doc, ...rest }): KeptPreset => ({ ...rest, text: JSON.stringify(doc) }),
    );
    try {
      await this.#store.putPresets(rows);
    } catch {
      // They can still be used, and saved as a file.
      this.kept = false;
    }
  }

  #presetOf(one: OwnPreset): Preset {
    const known = this.#seen.get(one) ?? asPreset(one);
    this.#seen.set(one, known);
    return known;
  }

  #set(all: readonly OwnPreset[]): void {
    this.#all = [...all].sort((a, b) => b.made - a.made);
    this.#seen = new Map([...this.#seen].filter(([one]) => this.#all.includes(one)));
    this.#groups = null;
    for (const listener of [...this.#listeners]) listener();
  }
}
