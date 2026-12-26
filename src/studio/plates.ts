import { contrast, fromOklch, toOklch } from '../doc/colour.ts';
import type { Palette } from '../doc/types.ts';

/** What the panels are made of. The same greys are at the top of `styles.css`. */
export const SHELL = { panel: '#fafafa', well: '#e6e6e5', ink: '#161616' };

/** Least contrast of a mark, and of words, with what they lie on (WCAG 2.2, 1.4.11 and 1.4.3). */
export const MARKS = 3;
export const WORDS = 4.5;

/** Least contrast of the ground with the paper that lies on it. */
export const GROUND = 1.8;

/** Below this a colour reads as a grey. */
const GREY = 0.055;

export interface Plates {
  paper: string;
  /** Reads on the paper as words do. Also what the buttons there are filled with. */
  words: string;
  /** Lows, middles and highs, one ink each, all of them seen on the paper. */
  registers: readonly [string, string, string];
  /** The one colour that the grey panels take from the sheet. */
  accent: string;
  /** Words on it, where something chosen is filled with it. */
  onAccent: string;
  /** What the sheet lies on, and words there. */
  ground: string;
  onGround: string;
}

/**
 * The colours that the studio borrows from the open sheet. The sound is printed
 * on the paper of the sheet in its inks, and an ink that would not be seen
 * there is made darker or lighter, but keeps its hue.
 */
export function platesOf(palette: Palette): Plates {
  const paper = palette.paper.toLowerCase();
  const inks = palette.inks.map((ink) => ink.toLowerCase());
  const [main = SHELL.ink] = inks;
  const strongest = inks.reduce((a, b) => (contrast(b, paper) > contrast(a, paper) ? b : a), main);
  const words = [main, strongest].find((ink) => contrast(ink, paper) >= WORDS) ?? plainOn(paper);
  // An ink that is the paper itself prints nothing, so another takes its row.
  const seen = inks.filter((ink) => contrast(ink, paper) > 1.05);
  const printed = seen.length ? seen : [words];
  const register = (at: number) => clearOf(printed[at % printed.length] as string, paper, MARKS);
  const hued = inks.filter((ink) => toOklch(ink)[1] >= GREY);
  const stands = (colour: string) => contrast(colour, SHELL.well) >= MARKS;
  const accent =
    hued.find(stands) ??
    (hued[0] && clearOf(hued[0], SHELL.well, MARKS)) ??
    (toOklch(paper)[1] >= GREY ? clearOf(paper, SHELL.well, MARKS) : SHELL.ink);
  const ground = groundOf(paper);
  return {
    ...{ paper, words, accent, onAccent: plainOn(accent), ground, onGround: plainOn(ground) },
    registers: [register(0), register(1), register(2)],
  };
}

/**
 * A middle tone that every paper stands out from: darker than a light one and
 * lighter than a dark one. It leans towards the hue of the paper, so little
 * that the inks on the sheet are still judged as beside a grey.
 */
function groundOf(paper: string): string {
  const [light, chroma, hue] = toOklch(paper);
  const lean = Math.min(0.018, chroma * 0.4);
  const [start, step] = light > 0.62 ? [0.55, -0.01] : [0.8, 0.01];
  for (let at = start; at > 0 && at < 1; at += step) {
    const { hex } = fromOklch([at, lean, hue]);
    if (contrast(hex, paper) >= GROUND) return hex;
  }
  return plainOn(paper);
}

/** Black or white, whichever reads better there. One of the two always reaches 4.5:1. */
export const plainOn = (ground: string): string =>
  contrast('#000000', ground) >= contrast('#ffffff', ground) ? '#000000' : '#ffffff';

/** The same hue, as much darker or lighter as it takes to stand out from the ground. */
export function clearOf(colour: string, ground: string, least: number): string {
  if (contrast(colour, ground) >= least) return colour;
  const [light, chroma, hue] = toOklch(colour);
  const [under] = toOklch(ground);
  // First the way it already leans, so that a pale ink on dark paper gets paler.
  const ways = light >= under ? [1, 0] : [0, 1];
  for (const end of ways) {
    for (let step = 1; step <= 24; step++) {
      const { hex } = fromOklch([light + ((end - light) * step) / 24, chroma, hue]);
      if (contrast(hex, ground) >= least) return hex;
    }
  }
  return plainOn(ground);
}
