import type { Box, Layer } from '../art/geometry.ts';
import type { ResolvedStop } from '../doc/colour.ts';
import type { Blend, ImageObject, TextureKind } from '../doc/types.ts';
import type { Outline } from '../text/path.ts';
import type { Matrix } from './matrix.ts';

/**
 * What a document looks like, ready to draw. Canvas, PNG, SVG and PDF read
 * this and nothing else. Colours are final, and every leaf has a matrix from
 * its own coordinates to the page, in millimetres.
 */
export interface Scene {
  title: string;
  /** The trimmed sheet, and how far the picture goes on outside it. */
  width: number;
  height: number;
  bleed: number;
  ground: Fill | null;
  nodes: readonly SceneNode[];
}

export interface SolidFill {
  type: 'solid';
  hex: string;
  alpha: number;
}

/**
 * A gradient in its simplest form: linear from (0, 0) to (1, 0), or radial
 * around the origin with a radius of 1. The matrix lays it over the object.
 */
export interface GradientFill {
  type: 'linear' | 'radial';
  matrix: Matrix;
  /** Near enough to each other to be mixed in sRGB. */
  stops: readonly ResolvedStop[];
}

export type Fill = SolidFill | GradientFill;

export interface Stroke {
  fill: Fill;
  width: number;
  /** In millimetres. */
  dash: readonly number[];
  cap: 'butt' | 'round' | 'square';
}

interface NodeBase {
  /** Of the object it comes from. */
  id: string;
  /** Given by a person, or the words of a text. Layers of an SVG are called this. */
  name: string;
}

export interface PathNode extends NodeBase {
  kind: 'path';
  matrix: Matrix;
  outline: Outline;
  evenOdd: boolean;
  fill: Fill | null;
  stroke: Stroke | null;
  alpha: number;
  blend: Blend;
}

export interface Ink {
  layer: Layer;
  hex: string;
  alpha: number;
  blend: Blend;
  /** How far off this ink is printed, in artwork units. */
  dx: number;
  dy: number;
}

/**
 * Inks print one after another straight onto what is below them. They are
 * clipped to the frame one by one, because a clipped group would shut the
 * paper out of the mixing.
 */
export interface ArtNode extends NodeBase {
  kind: 'art';
  matrix: Matrix;
  /** In artwork units, its corner at the origin. */
  frame: Box;
  inks: readonly Ink[];
}

export interface PictureNode extends NodeBase {
  kind: 'picture';
  matrix: Matrix;
  /** Its frame, in millimetres from its own corner. */
  width: number;
  height: number;
  asset: string;
  /** `silhouette` is only what the picture covers, in `hex`. Masks are made of it. */
  treatment: ImageObject['treatment'] | 'silhouette';
  hex: string;
  /** Where the whole picture lies. What is outside the frame is cut off. */
  picture: Box;
  alpha: number;
  blend: Blend;
}

export interface TextureNode extends NodeBase {
  kind: 'texture';
  matrix: Matrix;
  width: number;
  height: number;
  texture: TextureKind;
  grain: number;
  amount: number;
  seed: number;
  hex: string;
  alpha: number;
  blend: Blend;
}

/** Put together on its own before it meets what is below. */
export interface BranchNode extends NodeBase {
  kind: 'branch';
  alpha: number;
  blend: Blend;
  /** Only what lies inside these shows. */
  mask: readonly SceneNode[] | null;
  children: readonly SceneNode[];
}

export type SceneNode = PathNode | ArtNode | PictureNode | TextureNode | BranchNode;
