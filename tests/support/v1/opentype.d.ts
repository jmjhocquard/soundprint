/** The part of opentype.js 2 that the typesetter uses. The package ships no types. */
declare module 'opentype.js' {
  export type PathCommand =
    | { type: 'M' | 'L'; x: number; y: number }
    | { type: 'Q'; x: number; y: number; x1: number; y1: number }
    | { type: 'C'; x: number; y: number; x1: number; y1: number; x2: number; y2: number }
    | { type: 'Z' };
  export interface RenderOptions {
    kerning?: boolean;
    letterSpacing?: number;
  }
  export interface Font {
    unitsPerEm: number;
    charToGlyphIndex(char: string): number;
    getAdvanceWidth(text: string, size: number, options?: RenderOptions): number;
    getPath(
      text: string,
      x: number,
      y: number,
      size: number,
      options?: RenderOptions,
    ): { commands: PathCommand[] };
  }
  export function parse(buffer: ArrayBuffer): Font;
}
