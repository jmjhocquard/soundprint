import type { Box, Layer } from '../../../src/art/geometry.ts';

/** A 1.x sheet has three inks. */
export type SheetInk = 0 | 1 | 2;

export type Blend = 'normal' | 'multiply' | 'screen';

export type Face = 'grotesk' | 'wide' | 'condensed' | 'serif' | 'mono' | 'gothic' | 'caption';

export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export interface PathNode {
  kind: 'path';
  /** Absolute M, L, Q, C and Z only. */
  d: string;
  fill: string;
}

export interface RectNode extends Box {
  kind: 'rect';
  fill: string;
}

/** Live text, used only for characters the fonts here lack. */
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

export type SheetNode = PathNode | RectNode | TextNode;

/** Paper, words and the frame the artwork goes in. */
export interface Layout {
  width: number;
  height: number;
  paper: string;
  inks: readonly [string, string, string];
  /** How each ink mixes with the paper and the inks under it. */
  blends: readonly [Blend, Blend, Blend];
  art: Box;
  title: string;
  description: string;
  /** Printed over the artwork. */
  nodes: SheetNode[];
}

/** A finished sheet. Every renderer and exporter reads this and nothing else. */
export interface Sheet extends Layout {
  layers: readonly Layer[];
}

interface FaceSetting {
  /** Height of capitals as a share of the font size. */
  cap: number;
  tracking: number;
  /** Baseline to baseline, as a share of the size. */
  leading: number;
  /** Stand-ins for characters the font lacks. */
  fallback: string;
  weight: number;
}

const SANS = "'Helvetica Neue', Arial, 'Noto Sans', sans-serif";
export const FACES: Record<Face, FaceSetting> = {
  grotesk: { cap: 0.7, tracking: -0.03, leading: 0.88, fallback: SANS, weight: 900 },
  wide: { cap: 0.75, tracking: -0.035, leading: 0.98, fallback: SANS, weight: 700 },
  condensed: { cap: 0.8, tracking: -0.005, leading: 0.88, fallback: SANS, weight: 800 },
  serif: {
    cap: 0.75,
    tracking: -0.015,
    leading: 0.98,
    fallback: "Georgia, 'Noto Serif', serif",
    weight: 400,
  },
  mono: {
    cap: 0.8,
    tracking: -0.05,
    leading: 1.12,
    fallback: 'ui-monospace, monospace',
    weight: 400,
  },
  gothic: {
    cap: 0.6,
    tracking: 0,
    leading: 0.78,
    fallback: "Georgia, 'Noto Serif', serif",
    weight: 700,
  },
  caption: {
    cap: 0.7,
    tracking: 0.01,
    leading: 1.45,
    fallback: 'ui-monospace, monospace',
    weight: 400,
  },
};

/** Two decimals is a hundredth of a unit on a 3000 unit sheet. */
export function num(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}
