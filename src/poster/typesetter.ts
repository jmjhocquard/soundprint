import { type Font, type PathCommand, parse } from 'opentype.js';
import { type Face, type Matrix, num, type PosterNode } from './model.ts';

/** How far ink reaches from the origin of a line, in poster units. */
export interface Ink {
  /** Blank space before the first glyph. Large type is shifted left by this. */
  left: number;
  /** Above the baseline. Accented capitals reach past the cap height. */
  ascent: number;
  /** Below the baseline. */
  descent: number;
}

export interface Line {
  /** Advance width in poster units at the requested size. */
  width: number;
  ink(): Ink;
  /** Places the line with its baseline start at the matrix origin. */
  place(matrix: Matrix, fill: string): PosterNode;
}

export interface Typesetter {
  line(text: string, face: Face, size: number, tracking?: number): Line;
}

/** Measures live text in a system font, for a font size of 1. */
export type SystemMeasure = (text: string, face: Face) => Ink & { width: number };

/** Font files per face, in lookup order. */
export type FontFiles = Record<Face, readonly ArrayBuffer[]>;

/** Turns text into outlines, so exports look the same without the fonts installed. */
export function createTypesetter(
  files: FontFiles,
  measureSystem: SystemMeasure = estimate,
): Typesetter {
  const faces: Record<Face, Font[]> = {
    display: files.display.map((file) => parse(file)),
    mono: files.mono.map((file) => parse(file)),
  };

  return {
    line(text, face, size, tracking = 0) {
      const runs = splitRuns(text, faces[face]);
      if (!runs) return liveLine(text, face, size, measureSystem(text, face));
      const options = { kerning: true, letterSpacing: tracking };
      const widths = runs.map((run) => run.font.getAdvanceWidth(run.text, size, options));
      // letterSpacing also trails the last glyph. Drop it so right alignment is exact.
      const width = Math.max(0, widths.reduce((a, b) => a + b, 0) - tracking * size);
      const commands = () => {
        let x = 0;
        return runs.flatMap((run, i) => {
          const glyphs = run.font.getPath(run.text, x, 0, size, options).commands;
          x += widths[i] ?? 0;
          return glyphs;
        });
      };
      return {
        width,
        ink: () => inkOf(commands()),
        place: (matrix, fill) => ({ kind: 'path', d: toPathData(commands(), matrix), fill }),
      };
    },
  };
}

interface Run {
  font: Font;
  text: string;
}

/** Groups characters by the first font that has them. Null if any character has none. */
function splitRuns(text: string, fonts: readonly Font[]): Run[] | null {
  const runs: Run[] = [];
  for (const char of text.normalize('NFC')) {
    const font = fonts.find((candidate) => candidate.charToGlyphIndex(char) > 0);
    if (!font) return null;
    const last = runs.at(-1);
    if (last?.font === font) last.text += char;
    else runs.push({ font, text: char });
  }
  return runs;
}

/** Bounds of the outlines. Control points are included, since curves stay inside them. */
function inkOf(commands: readonly PathCommand[]): Ink {
  let left = Number.POSITIVE_INFINITY;
  let top = 0;
  let bottom = 0;
  const reach = (x: number, y: number) => {
    left = Math.min(left, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  };
  for (const command of commands) {
    if (command.type === 'Z') continue;
    reach(command.x, command.y);
    if (command.type === 'Q' || command.type === 'C') reach(command.x1, command.y1);
    if (command.type === 'C') reach(command.x2, command.y2);
  }
  return { left: Number.isFinite(left) ? left : 0, ascent: -top, descent: bottom };
}

function liveLine(text: string, face: Face, size: number, unit: ReturnType<SystemMeasure>): Line {
  const width = unit.width * size;
  return {
    width,
    ink: () => ({
      left: unit.left * size,
      ascent: unit.ascent * size,
      descent: unit.descent * size,
    }),
    place: (matrix, fill) => ({ kind: 'text', text, face, size, width, matrix, fill }),
  };
}

const WIDE =
  /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]|\p{Extended_Pictographic}/u;

/** Used where there is no canvas to measure with, such as tests. */
function estimate(text: string): Ink & { width: number } {
  let width = 0;
  for (const { segment } of new Intl.Segmenter().segment(text))
    width += WIDE.test(segment) ? 1 : 0.52;
  return { width, left: 0, ascent: 0.88, descent: 0.2 };
}

function toPathData(commands: readonly PathCommand[], [a, b, c, d, e, f]: Matrix): string {
  const point = (x: number, y: number) => `${num(a * x + c * y + e)} ${num(b * x + d * y + f)}`;
  let data = '';
  for (const command of commands) {
    if (command.type === 'Z') data += 'Z';
    else if (command.type === 'Q') {
      data += `Q${point(command.x1, command.y1)} ${point(command.x, command.y)}`;
    } else if (command.type === 'C') {
      data += `C${point(command.x1, command.y1)} ${point(command.x2, command.y2)} ${point(command.x, command.y)}`;
    } else data += `${command.type}${point(command.x, command.y)}`;
  }
  return data;
}
