import { type Font, type PathCommand, parse } from 'opentype.js';
import { type Matrix, num, type PosterNode } from './model.ts';

export type Face = 'display' | 'mono';

export interface Line {
  /** Advance width in poster units at the requested size. */
  width: number;
  /** Blank space before the first glyph's ink. Large type is shifted left by this. */
  bearing: number;
  /** Places the line with its baseline start at the matrix origin. */
  place(matrix: Matrix, fill: string): PosterNode;
}

export interface Typesetter {
  line(text: string, face: Face, size: number, tracking?: number): Line;
}

/** Font files per face, in lookup order. */
export type FontFiles = Record<Face, readonly ArrayBuffer[]>;

/** Turns text into outlines, so exports look the same without the fonts installed. */
export function createTypesetter(files: FontFiles): Typesetter {
  const faces: Record<Face, Font[]> = {
    display: files.display.map((file) => parse(file)),
    mono: files.mono.map((file) => parse(file)),
  };

  return {
    line(text, face, size, tracking = 0) {
      const runs = splitRuns(text, faces[face]);
      if (!runs) return liveLine(text, size);
      const options = { kerning: true, letterSpacing: tracking };
      const widths = runs.map((run) => run.font.getAdvanceWidth(run.text, size, options));
      // letterSpacing also trails the last glyph. Drop it so right alignment is exact.
      const width = Math.max(0, widths.reduce((a, b) => a + b, 0) - tracking * size);
      const first = runs[0];
      const ink = first ? first.font.getPath(first.text.charAt(0), 0, 0, size).commands : [];
      const left = ink.reduce((x, c) => (c.type === 'Z' ? x : Math.min(x, c.x)), Infinity);
      return {
        width,
        bearing: Number.isFinite(left) ? left : 0,
        place(matrix, fill) {
          let x = 0;
          let d = '';
          runs.forEach((run, i) => {
            d += toPathData(run.font.getPath(run.text, x, 0, size, options).commands, matrix);
            x += widths[i] ?? 0;
          });
          return { kind: 'path', d, fill };
        },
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

function liveLine(text: string, size: number): Line {
  // Without a font file the width is an estimate. Both renderers fit the text to it.
  let ems = 0;
  for (const char of text)
    ems +=
      /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]|\p{Extended_Pictographic}/u.test(
        char,
      )
        ? 1
        : 0.52;
  // System fonts often stand taller than our capitals, so they are set smaller.
  const fitted = size * 0.8;
  const width = ems * fitted;
  return {
    width,
    bearing: 0,
    place: (matrix, fill) => ({ kind: 'text', text, size: fitted, width, matrix, fill }),
  };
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
