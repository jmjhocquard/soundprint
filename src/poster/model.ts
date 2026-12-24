/**
 * The composition model. A poster is a flat list of filled shapes in poster
 * units. The preview, the SVG file and the PNG file all read this one list.
 */

export type Face = 'display' | 'mono';

export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export interface PathNode {
  kind: 'path';
  d: string;
  fill: string;
}

export interface RectNode {
  kind: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
}

/** Live text, used only for characters the poster fonts lack. */
export interface TextNode {
  kind: 'text';
  text: string;
  face: Face;
  size: number;
  /** Renderers squeeze or stretch the text to exactly this width. */
  width: number;
  matrix: Matrix;
  fill: string;
}

export type PosterNode = PathNode | RectNode | TextNode;

export interface Composition {
  width: number;
  height: number;
  background: string;
  title: string;
  description: string;
  nodes: PosterNode[];
}

/** Capital height as a share of the font size, from each font's OS/2 table. */
export const CAP_HEIGHT = { display: 0.7, mono: 0.698 } as const;

/** System fonts for live text. */
export const FALLBACK_FONTS: Record<Face, { family: string; weight: number }> = {
  display: { family: "'Arial Narrow', 'Helvetica Neue', 'Noto Sans', sans-serif", weight: 700 },
  mono: { family: "'IBM Plex Mono', ui-monospace, monospace", weight: 500 },
};

/** Two decimals is a hundredth of a unit on a 3000 unit poster. */
export function num(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}
