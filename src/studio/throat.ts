import type { Range } from '../art/passage.ts';

/** Where the sound is on the screen, in pixels of the window. */
export interface TapePlace {
  /** The start of the whole sound, and its length. Zoomed, both reach out of sight. */
  left: number;
  width: number;
  /** What is seen of it. */
  from: number;
  to: number;
  /** The width of the line it is folded to. No passage can be read off that, so all of its paper runs on. */
  band?: number;
}

/** Hands the place of the tape to the stage, without rendering the studio for each scroll. */
export class TapeSpot {
  #place: TapePlace | null = null;
  #listeners = new Set<() => void>();
  readonly get = (): TapePlace | null => this.#place;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  set(next: TapePlace | null): void {
    const last = this.#place;
    const same =
      last && next
        ? (['left', 'width', 'from', 'to', 'band'] as const).every((key) => next[key] === last[key])
        : last === next;
    if (same) return;
    this.#place = next;
    for (const listener of this.#listeners) listener();
  }
}

/** The paper between the passage and the sheet, in pixels of the stage. */
export interface Throat {
  /** Its two ends at the upper edge of the stage. */
  top: readonly [number, number];
  /** The corners of the sheet that it runs down to. */
  foot: readonly [number, number];
  tall: number;
}

/** So little of it says nothing. */
const LEAST = 8;

/** The paper that joins the passage to its sheet. Null where there is no room for it, or no tape. */
export function throatOf(
  range: Range,
  tape: TapePlace | null,
  /** The left edge of the stage in the window. */
  stage: number,
  sheet: { x: number; y: number; width: number },
): Throat | null {
  if (!tape || tape.width <= 0 || sheet.y < LEAST) return null;
  const at = (time: number) =>
    Math.min(tape.to, Math.max(tape.from, tape.left + time * tape.width)) - stage;
  return {
    top: tape.band ? [-stage, tape.band - stage] : [at(range.from), at(range.to)],
    foot: [sheet.x, sheet.x + sheet.width],
    tall: sheet.y,
  };
}

/** It goes on under the sheet, so that no line is seen where they meet. */
const UNDER = 2;

/** Its outline. It leaves the tape and meets the sheet upright, as bent paper does. */
export function outlineOf({ top: [a, b], foot: [c, d], tall }: Throat): string {
  const [high, low] = [tall * 0.55, tall * 0.45];
  return `M${a} 0C${a} ${high} ${c} ${low} ${c} ${tall}v${UNDER}H${d}v${-UNDER}C${d} ${low} ${b} ${high} ${b} 0Z`;
}
