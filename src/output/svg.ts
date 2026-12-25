import type { Layer } from '../art/geometry.ts';
import { IDENTITY, type Matrix, times } from '../scene/matrix.ts';
import type {
  ArtNode,
  BranchNode,
  Fill,
  PathNode,
  PictureNode,
  Scene,
  SceneNode,
  TextureNode,
} from '../scene/types.ts';
import type { Outline } from '../text/path.ts';
import { pauses, type Waiting } from './pause.ts';
import { byWidth, markCount, type Pen, traceMark } from './pen.ts';
import { rasterPng } from './png.ts';
import { type Pictures, printed, type Raster, tileFor, tileRaster } from './rasters.ts';
import {
  type Bounds,
  boundsOf,
  clipOf,
  dashOf,
  decimalsFor,
  isEmpty,
  isPlain,
  MITRE,
  plain,
  rectOutline,
  sheetBounds,
  traceOutline,
  whitened,
} from './trace.ts';

export interface SvgOptions extends Pick<Waiting, 'signal'> {
  ground: boolean;
  bleed: boolean;
  /** What the size of the file is given in. A pixel is 25.4 / 96 mm. */
  unit: 'mm' | 'px';
  pictures: Pictures;
}

/** Pixels of a texture to a millimetre. Enough for its finest grain in print. */
const TEXTURE_DENSITY = 12;
const PIXELS = 96 / 25.4;

/**
 * Writes a scene as a standalone SVG: real outlines, one group for each ink,
 * nothing that has to be loaded. Only photographs and paper textures are pixels.
 */
export async function toSvg(scene: Scene, options: SvgOptions): Promise<string> {
  const [left, top, right, bottom] = sheetBounds(scene, options.bleed);
  const [width, height] = [right - left, bottom - top];
  const size = (value: number) =>
    options.unit === 'mm' ? `${plain(value, 4)}mm` : plain(value * PIXELS, 3);
  const writer = new Writer(scene, options.pictures, pauses(options.signal));
  const body: string[] = [];
  if (options.ground && scene.ground) {
    const outline = rectOutline(sheetBounds(scene, true));
    body.push(
      `<path id="${writer.name('paper')}" d="${writer.outline(outline, IDENTITY)}" ${writer.paint('fill', scene.ground)}/>`,
    );
  }
  body.push(await writer.nodes(scene.nodes));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${size(width)}" height="${size(height)}" viewBox="${[left, top, width, height].map((value) => plain(value, 4)).join(' ')}" role="img">`,
    `<title>${escapeXml(scene.title)}</title>`,
    ...(writer.defs.length ? [`<defs>${writer.defs.join('')}</defs>`] : []),
    ...body.filter(Boolean),
    '</svg>',
    '',
  ].join('\n');
}

/**
 * Blend and opacity stand on the element itself. A group around it would shut
 * the paper out. A group that has to be alone says so, because WebKit does not
 * take a clipping path for a reason.
 */
function mixing({ alpha, blend }: { alpha: number; blend: string }, alone = false): string {
  const style = [
    ...(alone ? ['isolation:isolate'] : []),
    ...(blend === 'normal' ? [] : [`mix-blend-mode:${blend}`]),
  ].join(';');
  const seen = alpha < 1 ? ` opacity="${plain(Math.max(0, alpha), 4)}"` : '';
  return seen + (style && ` style="${style}"`);
}

const transform = (matrix: Matrix): string =>
  matrix.every((value, i) => value === IDENTITY[i])
    ? ''
    : ` transform="matrix(${matrix.map((value) => plain(value, 7)).join(' ')})"`;

class Writer {
  readonly defs: string[] = [];
  readonly #scene: Scene;
  readonly #pictures: Pictures;
  readonly #breathe: () => Promise<void>;
  readonly #used = new Set<string>();
  /** Definitions by what they hold, so that nothing is written twice. */
  readonly #shared = new Map<string, string>();
  readonly #files = new WeakMap<Raster, Promise<string>>();

  constructor(scene: Scene, pictures: Pictures, breathe: () => Promise<void>) {
    this.#scene = scene;
    this.#pictures = pictures;
    this.#breathe = breathe;
  }

  /** An id that says what something is. Only letters and figures of a name get into it. */
  name(from: string): string {
    const base =
      from
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase()
        .slice(0, 40) || 'object';
    // An id may not start with a figure.
    const safe = /^[a-z]/.test(base) ? base : `n${base}`;
    let id = safe;
    for (let n = 2; this.#used.has(id); n++) id = `${safe}-${n}`;
    this.#used.add(id);
    return id;
  }

  #define(kind: string, write: (id: string) => string): string {
    const content = write('');
    let id = this.#shared.get(content);
    if (!id) {
      id = this.name(kind);
      this.#shared.set(content, id);
      this.defs.push(write(id));
    }
    return id;
  }

  /** Editors show the name a person gave. It is only ever text, never an id. */
  #label(name: string): string {
    const text = escapeXml(name.slice(0, 80));
    return ` id="${this.name(name)}" inkscape:label="${text}" data-name="${text}"`;
  }

  paint(property: 'fill' | 'stroke', fill: Fill): string {
    if (fill.type === 'solid') {
      const seen =
        fill.alpha < 1 ? ` ${property}-opacity="${plain(Math.max(0, fill.alpha), 4)}"` : '';
      return `${property}="${fill.hex}"${seen}`;
    }
    const { type, matrix, stops } = fill;
    const list = stops
      .map(
        ({ at, hex, alpha }) =>
          `<stop offset="${plain(at, 5)}" stop-color="${hex}"${alpha < 1 ? ` stop-opacity="${plain(alpha, 4)}"` : ''}/>`,
      )
      .join('');
    const shape = type === 'linear' ? 'x1="0" y1="0" x2="1" y2="0"' : 'cx="0" cy="0" r="1"';
    const placed = transform(matrix).replace('transform', 'gradientTransform');
    const id = this.#define(
      'gradient',
      (name) =>
        `<${type}Gradient id="${name}" gradientUnits="userSpaceOnUse" ${shape}${placed}>${list}</${type}Gradient>`,
    );
    return `${property}="url(#${id})"`;
  }

  outline(outline: Outline, matrix: Matrix): string {
    const path = new PathData(decimalsFor(this.#scene, matrix, 'outline'));
    traceOutline(outline, path);
    return path.done();
  }

  async nodes(nodes: readonly SceneNode[]): Promise<string> {
    const out: string[] = [];
    for (const node of nodes) {
      await this.#breathe();
      out.push(await this.#node(node));
    }
    return out.filter(Boolean).join('\n');
  }

  async #node(node: SceneNode): Promise<string> {
    switch (node.kind) {
      case 'path':
        return this.#path(node);
      case 'art':
        return this.#art(node);
      case 'picture':
        return this.#picture(node);
      case 'texture':
        return this.#texture(node);
      case 'branch':
        return this.#branch(node);
    }
  }

  #path(node: PathNode): string {
    const { outline, matrix, evenOdd, fill, stroke } = node;
    const attributes = [fill ? this.paint('fill', fill) : 'fill="none"'];
    if (evenOdd) attributes.push('fill-rule="evenodd"');
    if (stroke) {
      attributes.push(
        this.paint('stroke', stroke.fill),
        `stroke-width="${plain(stroke.width, 4)}"`,
        `stroke-miterlimit="${MITRE}"`,
      );
      if (stroke.cap !== 'butt') attributes.push(`stroke-linecap="${stroke.cap}"`);
      const dash = dashOf(stroke.dash);
      if (dash) attributes.push(`stroke-dasharray="${dash}"`);
    }
    return `<path${this.#label(node.name)}${transform(matrix)}${mixing(node)} ${attributes.join(' ')} d="${this.outline(outline, matrix)}"/>`;
  }

  #clipRect([left, top, right, bottom]: Bounds): string {
    const box = [left, top, right - left, bottom - top].map((value) => plain(value, 4));
    return this.#define(
      'frame',
      (id) =>
        `<clipPath id="${id}"><rect x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}"/></clipPath>`,
    );
  }

  #art(node: ArtNode): string {
    const { x, y, width, height } = node.frame;
    const frame = this.#clipRect([x, y, x + width, y + height]);
    const decimals = decimalsFor(this.#scene, node.matrix, 'art');
    const inks = node.inks.map((ink) => {
      const { layer, hex, dx, dy } = ink;
      const drawn = layerPaths(layer, hex, decimals);
      const slipped = dx || dy ? `<g${transform([1, 0, 0, 1, dx, dy])}>${drawn}</g>` : drawn;
      const id = this.name(`${node.name} ink ${layer.ink + 1}`);
      return `<g id="${id}"${transform(node.matrix)} clip-path="url(#${frame})"${mixing(ink)}>${slipped}</g>`;
    });
    return `<g${this.#label(node.name)}>${inks.join('\n')}</g>`;
  }

  /** The same pixels are packed only once. */
  #file(raster: Raster): Promise<string> {
    let file = this.#files.get(raster);
    if (!file) {
      file = (
        raster.jpeg
          ? Promise.resolve(new Blob([raster.jpeg], { type: 'image/jpeg' }))
          : rasterPng(raster)
      ).then(dataUrl);
      this.#files.set(raster, file);
    }
    return file;
  }

  async #picture(node: PictureNode): Promise<string> {
    const raster = this.#pictures(node.asset);
    if (!raster) return '';
    const { x, y, width, height } = node.picture;
    const look = printed(node, raster);
    const frame = this.#clipRect([0, 0, node.width, node.height]);
    let inside: string;
    if (look.kind === 'dots') {
      const place: Matrix = [width / look.width, 0, 0, height / look.height, x, y];
      const decimals = decimalsFor(this.#scene, times(node.matrix, place), 'art');
      inside = `<g${transform(place)}>${layerPaths(look.layer, node.hex, decimals)}</g>`;
    } else {
      const box = [x, y, width, height].map((value) => plain(value, 4));
      inside = `<image x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}" preserveAspectRatio="none" href="${await this.#file(look.raster)}"/>`;
    }
    return `<g${this.#label(node.name)}${transform(node.matrix)} clip-path="url(#${frame})"${mixing(node)}>${inside}</g>`;
  }

  async #texture(node: TextureNode): Promise<string> {
    const tile = tileFor(node, TEXTURE_DENSITY);
    const length = plain(tile.length, 5);
    const href = await dataUrl(await rasterPng(tileRaster(tile, node.hex)));
    const pattern = this.#define(
      'texture',
      (id) =>
        `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${length}" height="${length}"><image width="${length}" height="${length}" preserveAspectRatio="none" href="${href}"/></pattern>`,
    );
    return `<rect${this.#label(node.name)}${transform(node.matrix)}${mixing(node)} width="${plain(node.width, 4)}" height="${plain(node.height, 4)}" fill="url(#${pattern})"/>`;
  }

  async #branch(branch: BranchNode): Promise<string> {
    const { mask, children } = branch;
    if (isEmpty(boundsOf(branch))) return '';
    let cut = '';
    const clip = clipOf(branch);
    if (clip) {
      const path = this.outline(clip.outline, clip.matrix);
      const rule = clip.evenOdd ? ' clip-rule="evenodd"' : '';
      const id = this.#define(
        'clip',
        (name) =>
          `<clipPath id="${name}"><path${transform(clip.matrix)}${rule} d="${path}"/></clipPath>`,
      );
      cut = ` clip-path="url(#${id})"`;
    } else if (mask) {
      const [left, top, right, bottom] = boundsOf(branch);
      const box = [left, top, right - left, bottom - top].map((value) => plain(value, 4));
      const inside = await this.nodes(whitened(mask));
      const id = this.name('mask');
      this.defs.push(
        `<mask id="${id}" maskUnits="userSpaceOnUse" x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}">${inside}</mask>`,
      );
      cut = ` mask="url(#${id})"`;
    }
    let inside = await this.nodes(children);
    // WebKit lets blends right inside a masked group mix with what the mask has already thinned.
    if (mask && !clip) inside = `<g style="isolation:isolate">${inside}</g>`;
    return `<g${this.#label(branch.name)}${cut}${mixing(branch, !isPlain(branch))}>${inside}</g>`;
  }
}

function layerPaths(layer: Layer, hex: string, decimals: number): string {
  if (layer.kind === 'lines') {
    const paths = [...byWidth(layer)].map(
      ([width, marks]) =>
        `<path stroke-width="${plain(width, 4)}" d="${markPath(layer, marks, decimals)}"/>`,
    );
    return `<g fill="none" stroke="${hex}" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</g>`;
  }
  const rule = layer.kind === 'shapes' && layer.compound ? ' fill-rule="evenodd"' : '';
  const marks = Array(markCount(layer)).keys();
  return `<path fill="${hex}"${rule} d="${markPath(layer, marks, decimals)}"/>`;
}

function markPath(layer: Layer, marks: Iterable<number>, decimals: number): string {
  const path = new PathData(decimals);
  for (const mark of marks) traceMark(layer, mark, path);
  return path.done();
}

/** Writes path data. A command that repeats is written once. */
class PathData implements Pen {
  readonly #parts: string[] = [];
  readonly #decimals: number;
  #last = '';

  constructor(decimals: number) {
    this.#decimals = decimals;
  }
  #add(command: string, ...numbers: number[]): void {
    const values = numbers.map((value) => plain(value, this.#decimals)).join(' ');
    // Pairs after a move are lines, so a move always says so.
    this.#parts.push(command === this.#last && command !== 'M' ? ` ${values}` : command + values);
    this.#last = command;
  }
  move = (x: number, y: number) => this.#add('M', x, y);
  line = (x: number, y: number) => this.#add('L', x, y);
  curve = (cx: number, cy: number, x: number, y: number) => this.#add('Q', cx, cy, x, y);
  cubic = (ax: number, ay: number, bx: number, by: number, x: number, y: number) =>
    this.#add('C', ax, ay, bx, by, x, y);
  circle = (x: number, y: number, radius: number) => {
    // Small dots would all come out in the same few sizes.
    const [r, across] = [radius, radius * 2].map((value) => plain(value, this.#decimals + 1));
    const [left, middle] = [x - radius, y].map((value) => plain(value, this.#decimals + 1));
    this.#parts.push(`M${left} ${middle}a${r} ${r} 0 1 0 ${across} 0a${r} ${r} 0 1 0-${across} 0z`);
    this.#last = 'z';
  };
  close = () => {
    this.#parts.push('Z');
    this.#last = 'Z';
  };
  done(): string {
    return this.#parts.join('');
  }
}

async function dataUrl(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${file.type};base64,${btoa(text)}`;
}

/** Escapes markup and drops characters that XML 1.0 forbids. */
export function escapeXml(text: string): string {
  let safe = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const allowed =
      code === 0x9 ||
      code === 0xa ||
      code === 0xd ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      code >= 0x10000;
    if (allowed) safe += ENTITIES[char] ?? char;
  }
  return safe;
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
