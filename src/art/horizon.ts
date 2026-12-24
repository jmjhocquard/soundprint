/**
 * Hidden lines by floating horizon. Rows go in from front to back. Each keeps
 * only the parts that rise above everything in front of it, so ridges need no
 * paper-coloured fill to hide what is behind them, and plot or cut cleanly.
 */
export class Horizon {
  readonly #highest: Float64Array;

  constructor(samples: number) {
    this.#highest = new Float64Array(samples).fill(Number.NEGATIVE_INFINITY);
  }

  /** Height already covered at a sample. */
  at(index: number): number {
    return this.#highest[index] as number;
  }

  /**
   * Calls `visit` with each visible run as pairs of sample position and height.
   * Positions are fractional where a row passes behind another. NaN is a gap.
   */
  add(heights: ArrayLike<number>, visit: (run: number[]) => void): void {
    const top = this.#highest;
    let run: number[] = [];
    const finish = () => {
      if (run.length >= 4) visit(run);
      run = [];
    };
    for (let i = 0; i < top.length; i++) {
      const height = heights[i] as number;
      if (Number.isNaN(height)) {
        finish();
        continue;
      }
      const above = height > (top[i] as number);
      const last = i > 0 ? (heights[i - 1] as number) : Number.NaN;
      if (i > 0 && !Number.isNaN(last)) {
        const lastAbove = last > (top[i - 1] as number);
        if (above !== lastAbove) {
          const before = last - (top[i - 1] as number);
          const after = height - (top[i] as number);
          const cross =
            Number.isFinite(before) && Number.isFinite(after) ? before / (before - after) : 0;
          const x = i - 1 + cross;
          const y = last + (height - last) * cross;
          if (above) run = [x, y];
          else {
            run.push(x, y);
            finish();
          }
        }
      }
      if (above) run.push(i, height);
    }
    finish();
    for (let i = 0; i < top.length; i++) {
      const height = heights[i] as number;
      if (height > (top[i] as number)) top[i] = height;
    }
  }
}
