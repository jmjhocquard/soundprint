/** Commands as numbers: 0 move, 1 line, 2 quadratic, 3 cubic, 4 close, each with its points. */
export type Outline = readonly number[];
const POINTS = [1, 1, 2, 3, 0] as const;
export const pointsOf = (command: number): number => POINTS[command] as number;
