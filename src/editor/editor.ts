import type { Doc } from '../doc/types.ts';
import { type Evaluated, evaluate, type Resources } from '../scene/evaluate.ts';
import { abandon, begin, commit, type History, redo, settle, steps, undo } from './history.ts';
import { find, groupsAround, hasRoom, outermost } from './tree.ts';

/** Everything the panels and the sheet show. Another object whenever something has changed. */
export interface View {
  doc: Doc;
  shown: Evaluated;
  /** In the order of the document, back to front. */
  selection: readonly string[];
  /** The group a person has gone into, whose parts can be selected one by one. */
  inside: string | null;
  steps: { undo: string | null; redo: string | null };
}

/** The last step that was made, or taken back or forward. */
export interface Lately {
  how: 'did' | 'undid' | 'redid';
  label: string;
}

/** An edit made of many small ones, each worked out from where it began. */
export interface Gesture {
  readonly doc: Doc;
  readonly shown: Evaluated;
  to(change: (doc: Doc, shown: Evaluated) => Doc): void;
  end(): void;
  cancel(): void;
}

/** The document being worked on: its history, what is selected and how it looks. */
export class Editor {
  readonly #resources: Resources;
  readonly #listeners = new Set<() => void>();
  readonly #refusals = new Set<() => void>();
  #history: History<Doc>;
  #selection: readonly string[] = [];
  #inside: string | null = null;
  #shown: { doc: Doc; is: Evaluated } | null = null;
  #view: View | null = null;
  #gestures = 0;
  #lately: Lately | null = null;

  constructor(doc: Doc, resources: Resources) {
    this.#resources = resources;
    this.#history = begin(doc);
  }

  get doc(): Doc {
    return this.#history.now.value;
  }

  get shown(): Evaluated {
    const { doc } = this;
    if (this.#shown?.doc !== doc) this.#shown = { doc, is: evaluate(doc, this.#resources) };
    return this.#shown.is;
  }

  get view(): View {
    this.#view ??= {
      ...{ doc: this.doc, shown: this.shown, selection: this.#selection, inside: this.#inside },
      steps: steps(this.#history),
    };
    return this.#view;
  }

  /** What was done last. Another object each time. */
  get lately(): Lately | null {
    return this.#lately;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Told when an edit was not made because the sheet would hold more than can be kept. */
  onRefusal(listener: () => void): () => void {
    this.#refusals.add(listener);
    return () => this.#refusals.delete(listener);
  }

  /** The document with every state of it that can still be brought back. */
  get states(): readonly Doc[] {
    const { past, now, future } = this.#history;
    return [...past, now, ...future].map(({ value }) => value);
  }

  /** A font, a sound or an artwork has arrived. */
  refresh(): void {
    this.#shown = null;
    this.#changed();
  }

  /** Another document, with a history of its own. */
  open(doc: Doc): void {
    this.#history = begin(doc);
    this.#selection = [];
    this.#inside = null;
    this.#lately = null;
    this.#changed();
  }

  /**
   * One step. With `gesture`, edits of the same name are one step until
   * `settle`, as when a slider is held. False when it was refused.
   */
  edit(label: string, change: (doc: Doc, shown: Evaluated) => Doc, gesture?: string): boolean {
    return this.#commit(change(this.doc, this.shown), label, gesture ?? null);
  }

  /** An edit that also says what is selected after it. */
  put(label: string, { doc, ids }: { doc: Doc; ids: readonly string[] }): void {
    if (this.#commit(doc, label, null)) this.select(ids);
  }

  /** Starts an edit that follows the pointer. Nothing is written before the first change. */
  gesture(label: string): Gesture {
    const { doc, shown } = this;
    const name = `${label} ${++this.#gestures}`;
    let over = false;
    // Something else, such as an undo from the keyboard, can end it first.
    const mine = () => !over && (this.#history.open === name || this.doc === doc);
    const finish = (last: (history: History<Doc>) => History<Doc>) => {
      if (mine() && this.#history.open === name) this.#step(last(this.#history));
      over = true;
    };
    return {
      doc,
      shown,
      to: (change) => {
        if (mine()) this.#commit(change(doc, shown), label, name);
      },
      end: () => finish(settle),
      cancel: () => finish(abandon),
    };
  }

  settle(): void {
    this.#step(settle(this.#history));
  }

  undo(): void {
    const label = steps(this.#history).undo;
    if (label !== null) this.#lately = { how: 'undid', label };
    this.#step(undo(this.#history));
  }

  redo(): void {
    const label = steps(this.#history).redo;
    if (label !== null) this.#lately = { how: 'redid', label };
    this.#step(redo(this.#history));
  }

  select(ids: readonly string[], inside: string | null = this.#inside): void {
    const { doc } = this;
    const kept = outermost(doc, ids);
    const group = inside !== null && find(doc, inside)?.kind === 'group' ? inside : null;
    // Selecting something elsewhere leaves the group.
    const within = (id: string) => groupsAround(doc, id).some((around) => around.id === group);
    const next = group !== null && kept.every(within) ? group : null;
    const same =
      next === this.#inside &&
      kept.length === this.#selection.length &&
      kept.every((id, i) => id === this.#selection[i]);
    if (same) return;
    this.#selection = kept;
    this.#inside = next;
    this.#changed();
  }

  #commit(doc: Doc, label: string, gesture: string | null): boolean {
    if (!hasRoom(doc, this.doc)) {
      for (const listener of [...this.#refusals]) listener();
      return false;
    }
    if (doc !== this.doc) this.#lately = { how: 'did', label };
    this.#step(commit(this.#history, doc, label, gesture));
    return true;
  }

  #step(history: History<Doc>): void {
    if (history === this.#history) return;
    this.#history = history;
    // What an undo took away cannot stay selected.
    const { doc } = this;
    const kept = this.#selection.filter((id) => find(doc, id));
    if (kept.length !== this.#selection.length) this.#selection = kept;
    if (this.#inside !== null && !find(doc, this.#inside)) this.#inside = null;
    this.#changed();
  }

  #changed(): void {
    this.#view = null;
    for (const listener of [...this.#listeners]) listener();
  }
}
