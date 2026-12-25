import type { Layer } from '../art/geometry.ts';
import { toRgb } from '../doc/colour.ts';
import { byWidth, markCount, traceMark } from '../render/pen.ts';
import { IDENTITY, type Matrix, times } from '../scene/matrix.ts';
import type {
  ArtNode,
  BranchNode,
  Fill,
  GradientFill,
  Ink,
  PathNode,
  PictureNode,
  Scene,
  SceneNode,
  TextureNode,
} from '../scene/types.ts';
import type { Outline } from '../text/path.ts';
import { pauses, type Waiting } from './pause.ts';
import { type Pictures, printed, type Raster, tileFor, tileRaster } from './rasters.ts';
import {
  type Bounds,
  boundsOf,
  clipOf,
  decimalsFor,
  isEmpty,
  isPlain,
  MITRE,
  moved,
  needsPlate,
  type OutlinePen,
  plain,
  rectOutline,
  sheetBounds,
  traceOutline,
  whitened,
} from './trace.ts';

const POINT = 72 / 25.4;
/** Distance of the handles that make four curves read as a circle. */
const KAPPA = 0.5522847498;
/** Pixels of a texture to a millimetre. */
const TEXTURE_DENSITY = 12;

export interface PdfOptions extends Pick<Waiting, 'signal'> {
  ground: boolean;
  bleed: boolean;
  /** Crop marks around the trimmed sheet, outside the bleed. */
  marks: boolean;
  pictures: Pictures;
}

/** Crop marks start this far outside the bleed and are this long, in millimetres. */
const MARK_GAP = 2;
const MARK_LENGTH = 5;

/**
 * Writes a scene as a one-page PDF at its real size. Everything drawn is a
 * path, so there are no fonts to embed. Colours are plain RGB: there are no
 * separations and no colour profile in it.
 */
export async function toPdf(scene: Scene, options: PdfOptions): Promise<Blob> {
  const { width, height } = scene;
  const bleed = options.bleed ? scene.bleed : 0;
  const around = bleed + (options.marks ? MARK_GAP + MARK_LENGTH + 1 : 0);
  const media = [(width + around * 2) * POINT, (height + around * 2) * POINT] as const;
  // PDF counts up from the bottom left, the page counts down from the top left.
  const base: Matrix = [POINT, 0, 0, -POINT, around * POINT, media[1] - around * POINT];

  const file = new PdfFile();
  const page = new Content(file, scene, base, options.pictures, pauses(options.signal));
  const { out } = page;
  if (options.marks) out.push('q', page.clip(sheetBounds(scene, options.bleed)));
  if (options.ground && scene.ground) {
    await page.path({
      ...{ kind: 'path', id: '', name: '', matrix: IDENTITY, evenOdd: false },
      ...{ outline: rectOutline(sheetBounds(scene, true)), fill: scene.ground },
      ...{ stroke: null, alpha: 1, blend: 'normal' },
    });
  }
  await page.nodes(scene.nodes);
  if (options.marks) out.push('Q', cropMarks(scene, bleed, base));
  const content = await file.stream('', out.join('\n'));
  const box = (margin: number) => {
    const from = (around - margin) * POINT;
    const [right, top] = [media[0] - from, media[1] - from];
    return `[${[from, from, right, top].map((value) => plain(value, 3)).join(' ')}]`;
  };
  const pages = file.reserve();
  const only = file.add(
    `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${plain(media[0], 3)} ${plain(media[1], 3)}] /BleedBox ${box(bleed)} /TrimBox ${box(0)} /Contents ${content} 0 R /Resources ${page.resources()} /Group << /S /Transparency /CS /DeviceRGB /I true >> >>`,
  );
  file.fill(pages, `<< /Type /Pages /Kids [${only} 0 R] /Count 1 >>`);
  const root = file.add(`<< /Type /Catalog /Pages ${pages} 0 R >>`);
  const info = file.add(`<< /Title ${pdfText(scene.title)} /Creator (Soundprint) >>`);
  return file.done(root, info);
}

/** The objects of a file, numbered from 1. */
class PdfFile {
  readonly #objects: (readonly (string | Uint8Array)[])[] = [];

  add(...parts: (string | Uint8Array)[]): number {
    return this.#objects.push(parts);
  }
  /** A number for something that is written later. */
  reserve(): number {
    return this.add('null');
  }
  fill(number: number, text: string): void {
    this.#objects[number - 1] = [text];
  }
  async stream(entries: string, data: string | Uint8Array): Promise<number> {
    return this.packed(entries, 'FlateDecode', await deflate(data));
  }
  /** Something that is packed already. */
  packed(entries: string, filter: 'FlateDecode' | 'DCTDecode', data: Uint8Array): number {
    const head = `<< ${entries}${entries && ' '}/Length ${data.length} /Filter /${filter} >>`;
    return this.add(`${head}\nstream\n`, data, '\nendstream');
  }
  done(root: number, info: number): Blob {
    const encoder = new TextEncoder();
    const parts: Uint8Array[] = [];
    let length = 0;
    const write = (data: string | Uint8Array) => {
      const bytes = typeof data === 'string' ? encoder.encode(data) : data;
      parts.push(bytes);
      length += bytes.length;
    };
    write('%PDF-1.4\n');
    // Four high bytes tell older tools that this file is binary.
    write(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const offsets = this.#objects.map((object, i) => {
      const offset = length;
      write(`${i + 1} 0 obj\n`);
      for (const part of object) write(part);
      write('\nendobj\n');
      return offset;
    });
    const table = length;
    const size = offsets.length + 1;
    write(`xref\n0 ${size}\n0000000000 65535 f \n`);
    for (const offset of offsets) write(`${String(offset).padStart(10, '0')} 00000 n \n`);
    write(
      `trailer\n<< /Size ${size} /Root ${root} 0 R /Info ${info} 0 R >>\nstartxref\n${table}\n%%EOF\n`,
    );
    return new Blob(parts as BlobPart[], { type: 'application/pdf' });
  }
}

const RESOURCES = ['ExtGState', 'XObject', 'Pattern'] as const;

/**
 * Drawing operators of the page, or of a group in it. Outside `q` and `Q` the
 * coordinates are always the points of the page. Groups therefore need no
 * matrix, and the matrix of a pattern, which counts from the page or group it
 * is used in and not from where the drawing has got to, is the same in all.
 */
class Content {
  readonly out: string[] = [];
  readonly #file: PdfFile;
  readonly #scene: Scene;
  readonly #base: Matrix;
  readonly #pictures: Pictures;
  readonly #breathe: () => Promise<void>;
  readonly #names = new Map<string, { kind: (typeof RESOURCES)[number]; name: string }>();
  readonly #images: WeakMap<Raster, Promise<number>>;

  constructor(
    file: PdfFile,
    scene: Scene,
    base: Matrix,
    pictures: Pictures,
    breathe: () => Promise<void>,
    images = new WeakMap<Raster, Promise<number>>(),
  ) {
    this.#file = file;
    this.#scene = scene;
    this.#base = base;
    this.#pictures = pictures;
    this.#breathe = breathe;
    this.#images = images;
  }

  #inner = () =>
    new Content(this.#file, this.#scene, this.#base, this.#pictures, this.#breathe, this.#images);

  /** Names something for use in this content. The same thing keeps its name. */
  #use(kind: (typeof RESOURCES)[number], value: string): string {
    let known = this.#names.get(value);
    if (!known) {
      known = { kind, name: `${kind[0]}${this.#names.size}` };
      this.#names.set(value, known);
    }
    return `/${known.name}`;
  }

  resources(): string {
    const lists = RESOURCES.map((kind) => {
      const entries = [...this.#names]
        .filter(([, known]) => known.kind === kind)
        .map(([value, { name }]) => `/${name} ${value}`);
      return entries.length ? `/${kind} << ${entries.join(' ')} >>` : '';
    });
    return `<< ${lists.filter(Boolean).join(' ')} >>`;
  }

  #state(alpha: number, blend = 'normal'): void {
    if (alpha >= 1 && blend === 'normal') return;
    const a = plain(Math.max(0, Math.min(1, alpha)), 4);
    const state = `<< /Type /ExtGState /ca ${a} /CA ${a} /BM /${modeOf(blend)} >>`;
    this.out.push(`${this.#use('ExtGState', state)} gs`);
  }

  /** Everything drawn after this shows only as much as the group is light. */
  #mask(form: number): void {
    const state = `<< /Type /ExtGState /SMask << /Type /Mask /S /Luminosity /G ${form} 0 R >> >>`;
    this.out.push(`${this.#use('ExtGState', state)} gs`);
  }

  /** What this content holds, as a group of its own. */
  async #form(bounds: Bounds, space: 'DeviceRGB' | 'DeviceGray' = 'DeviceRGB'): Promise<number> {
    const box = moved(bounds, this.#base).map((value) => plain(value, 3));
    return this.#file.stream(
      `/Type /XObject /Subtype /Form /BBox [${box.join(' ')}] /Group << /S /Transparency /CS /${space} /I true >> /Resources ${this.resources()}`,
      this.out.join('\n'),
    );
  }

  /** Draws something apart, then lays it down as one thing. */
  async #apart(
    bounds: Bounds,
    { alpha, blend }: { alpha: number; blend: string },
    draw: (inner: Content) => Promise<void> | void,
  ): Promise<void> {
    const inner = this.#inner();
    await draw(inner);
    const form = await inner.#form(bounds);
    this.#state(alpha, blend);
    this.out.push(`${this.#use('XObject', `${form} 0 R`)} Do`);
  }

  rect([left, top, right, bottom]: Bounds): void {
    const box = [left, top, right - left, bottom - top].map((value) => plain(value, 4));
    this.out.push(`${box.join(' ')} re`);
  }

  /** Cuts what follows to a rectangle of the page. */
  clip(bounds: Bounds): string {
    const [left, bottom, right, top] = moved(bounds, this.#base);
    const box = [left, bottom, right - left, top - bottom].map((value) => plain(value, 3));
    return `${box.join(' ')} re W n`;
  }

  async nodes(nodes: readonly SceneNode[]): Promise<void> {
    for (const node of nodes) {
      await this.#breathe();
      await this.#node(node);
    }
  }

  async #node(node: SceneNode): Promise<void> {
    switch (node.kind) {
      case 'path':
        return this.path(node);
      case 'art':
        for (const ink of node.inks) await this.#ink(node, ink);
        return;
      case 'picture':
        return this.#picture(node);
      case 'texture':
        return this.#texture(node);
      case 'branch':
        return this.#branch(node);
    }
  }

  #outline(outline: Outline, matrix: Matrix): void {
    this.out.push(`${matrixText(matrix)} cm`);
    traceOutline(outline, pdfPen(this.out, decimalsFor(this.#scene, matrix, 'outline')));
  }

  /** Sets a colour or a gradient. `place` is where the object is on the page. */
  async #paint(fill: Fill, place: Matrix, use: 'fill' | 'stroke', bounds: Bounds): Promise<void> {
    if (fill.type === 'solid') {
      this.out.push(`${colour(fill.hex)} ${use === 'fill' ? 'rg' : 'RG'}`);
      return;
    }
    const matrix = times(this.#base, times(place, fill.matrix));
    if (fill.stops.some(({ alpha }) => alpha < 1)) {
      // PDF colours have no alpha. A grey twin of the gradient says how much shows.
      const twin = this.#inner();
      const grey = twin.#use('Pattern', shading(fill, matrix, 'DeviceGray'));
      twin.out.push(`/Pattern cs ${grey} scn`, twin.clip(bounds).replace(' W n', ' f'));
      this.#mask(await twin.#form(bounds, 'DeviceGray'));
    }
    const pattern = this.#use('Pattern', shading(fill, matrix, 'DeviceRGB'));
    const [space, set] = use === 'fill' ? ['cs', 'scn'] : ['CS', 'SCN'];
    this.out.push(`/Pattern ${space} ${pattern} ${set}`);
  }

  async path(node: PathNode): Promise<void> {
    const { outline, matrix, evenOdd, fill, stroke, alpha, blend } = node;
    const place = times(this.#base, matrix);
    const bounds = boundsOf(node);
    if (isEmpty(bounds)) return;
    if (fill) {
      this.out.push('q');
      this.#state(alpha * (fill.type === 'solid' ? fill.alpha : 1), blend);
      await this.#paint(fill, matrix, 'fill', bounds);
      this.#outline(outline, place);
      this.out.push(evenOdd ? 'f*' : 'f', 'Q');
    }
    if (stroke) {
      this.out.push('q');
      this.#state(alpha * (stroke.fill.type === 'solid' ? stroke.fill.alpha : 1), blend);
      await this.#paint(stroke.fill, matrix, 'stroke', bounds);
      const cap = { butt: 0, round: 1, square: 2 }[stroke.cap];
      this.out.push(`${plain(stroke.width, 4)} w ${cap} J 0 j ${MITRE} M`);
      const dash = stroke.dash.map((part) => plain(part, 4)).join(' ');
      if (dash) this.out.push(`[${dash}] 0 d`);
      this.#outline(outline, place);
      this.out.push('S', 'Q');
    }
  }

  async #ink(node: ArtNode, ink: Ink): Promise<void> {
    const { layer, hex, alpha, blend, dx, dy } = ink;
    const { x, y, width, height } = node.frame;
    const matrix = times(this.#base, node.matrix);
    const draw = (content: Content) => {
      content.out.push('q', `${matrixText(matrix)} cm`);
      content.rect([x, y, x + width, y + height]);
      content.out.push('W n');
      if (dx || dy) content.out.push(`${matrixText([1, 0, 0, 1, dx, dy])} cm`);
      drawLayer(content.out, layer, hex, decimalsFor(this.#scene, node.matrix, 'art'));
      content.out.push('Q');
    };
    this.out.push('q');
    if (needsPlate(layer, blend, alpha)) await this.#apart(boundsOf(node), ink, draw);
    else {
      this.#state(alpha, blend);
      draw(this);
    }
    this.out.push('Q');
  }

  #image(raster: Raster): Promise<number> {
    let image = this.#images.get(raster);
    if (!image) {
      image = imageObject(this.#file, raster);
      this.#images.set(raster, image);
    }
    return image;
  }

  async #picture(node: PictureNode): Promise<void> {
    const raster = this.#pictures(node.asset);
    if (!raster) return;
    const { x, y, width, height } = node.picture;
    const look = printed(node, raster);
    this.out.push('q');
    this.#state(node.alpha, node.blend);
    this.out.push(`${matrixText(times(this.#base, node.matrix))} cm`);
    this.rect([0, 0, node.width, node.height]);
    this.out.push('W n');
    if (look.kind === 'dots') {
      const place: Matrix = [width / look.width, 0, 0, height / look.height, x, y];
      this.out.push(`${matrixText(place)} cm`);
      const decimals = decimalsFor(this.#scene, times(node.matrix, place), 'art');
      drawLayer(this.out, look.layer, node.hex, decimals);
    } else {
      // A picture fills the unit square with its first row at the top, counting upwards.
      this.out.push(`${matrixText([width, 0, 0, -height, x, y + height])} cm`);
      const image = `${await this.#image(look.raster)} 0 R`;
      this.out.push(`${this.#use('XObject', image)} Do`);
    }
    this.out.push('Q');
  }

  async #texture(node: TextureNode): Promise<void> {
    const tile = tileFor(node, TEXTURE_DENSITY);
    const image = await imageObject(this.#file, tileRaster(tile, node.hex));
    const side = plain(tile.length, 5);
    const matrix = matrixText(times(this.#base, node.matrix));
    const pattern = await this.#file.stream(
      `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 ${side} ${side}] /XStep ${side} /YStep ${side} /Matrix [${matrix}] /Resources << /XObject << /T ${image} 0 R >> >>`,
      `${side} 0 0 -${side} 0 ${side} cm /T Do`,
    );
    this.out.push('q');
    this.#state(node.alpha, node.blend);
    this.out.push(`/Pattern cs ${this.#use('Pattern', `${pattern} 0 R`)} scn`, `${matrix} cm`);
    this.rect([0, 0, node.width, node.height]);
    this.out.push('f', 'Q');
  }

  async #branch(branch: BranchNode): Promise<void> {
    const { mask, children } = branch;
    const bounds = boundsOf(branch);
    if (isEmpty(bounds)) return;
    this.out.push('q');
    const clip = clipOf(branch);
    if (clip) {
      // There is no way back from a matrix but `Q`, which would undo the clip as well.
      const matrix = times(this.#base, clip.matrix);
      const decimals = decimalsFor(this.#scene, IDENTITY, 'outline');
      traceOutline(clip.outline, through(matrix, pdfPen(this.out, decimals)));
      this.out.push(clip.evenOdd ? 'W* n' : 'W n');
    } else if (mask) {
      const cover = this.#inner();
      await cover.nodes(whitened(mask));
      this.#mask(await cover.#form(bounds));
    }
    if (isPlain(branch)) await this.nodes(children);
    else await this.#apart(bounds, branch, (inner) => inner.nodes(children));
    this.out.push('Q');
  }
}

function drawLayer(out: string[], layer: Layer, hex: string, decimals: number): void {
  if (markCount(layer) === 0) return;
  const pen = pdfPen(out, decimals);
  if (layer.kind === 'lines') {
    out.push(`${colour(hex)} RG 1 J 1 j`);
    for (const [width, marks] of byWidth(layer)) {
      out.push(`${plain(width, 4)} w`);
      for (const mark of marks) traceMark(layer, mark, pen);
      out.push('S');
    }
    return;
  }
  out.push(`${colour(hex)} rg`);
  for (let i = 0; i < markCount(layer); i++) traceMark(layer, i, pen);
  out.push(layer.kind === 'shapes' && layer.compound ? 'f*' : 'f');
}

/** Moves every point before it is drawn. */
function through(matrix: Matrix, pen: OutlinePen): OutlinePen {
  const [a, b, c, d, e, f] = matrix;
  const x = (px: number, py: number) => a * px + c * py + e;
  const y = (px: number, py: number) => b * px + d * py + f;
  return {
    move: (px, py) => pen.move(x(px, py), y(px, py)),
    line: (px, py) => pen.line(x(px, py), y(px, py)),
    curve: (cx, cy, px, py) => pen.curve(x(cx, cy), y(cx, cy), x(px, py), y(px, py)),
    cubic: (ax, ay, bx, by, px, py) =>
      pen.cubic(x(ax, ay), y(ax, ay), x(bx, by), y(bx, by), x(px, py), y(px, py)),
    circle: () => {
      throw new Error('Outlines have no circles.');
    },
    close: () => pen.close(),
  };
}

function pdfPen(out: string[], decimals: number): OutlinePen {
  const n = (value: number) => plain(value, decimals);
  let [x, y] = [0, 0];
  const cubic = (ax: number, ay: number, bx: number, by: number, px: number, py: number) => {
    out.push(`${n(ax)} ${n(ay)} ${n(bx)} ${n(by)} ${n(px)} ${n(py)} c`);
    [x, y] = [px, py];
  };
  const move = (px: number, py: number) => {
    out.push(`${n(px)} ${n(py)} m`);
    [x, y] = [px, py];
  };
  return {
    move,
    line: (px, py) => {
      out.push(`${n(px)} ${n(py)} l`);
      [x, y] = [px, py];
    },
    // PDF has no quadratic curves. This cubic is the same curve exactly.
    curve: (cx, cy, px, py) =>
      cubic(
        x + ((cx - x) * 2) / 3,
        y + ((cy - y) * 2) / 3,
        px + ((cx - px) * 2) / 3,
        py + ((cy - py) * 2) / 3,
        px,
        py,
      ),
    circle: (cx, cy, r) => {
      const k = r * KAPPA;
      move(cx + r, cy);
      cubic(cx + r, cy + k, cx + k, cy + r, cx, cy + r);
      cubic(cx - k, cy + r, cx - r, cy + k, cx - r, cy);
      cubic(cx - r, cy - k, cx - k, cy - r, cx, cy - r);
      cubic(cx + k, cy - r, cx + r, cy - k, cx + r, cy);
      out.push('h');
    },
    close: () => out.push('h'),
    cubic,
  };
}

/** A gradient as a pattern, in colours or in the grey of its alpha. */
function shading(
  { type, stops }: GradientFill,
  matrix: Matrix,
  space: 'DeviceRGB' | 'DeviceGray',
): string {
  const value = ({ hex, alpha }: { hex: string; alpha: number }) =>
    space === 'DeviceGray' ? plain(alpha, 4) : colour(hex);
  const list = [...stops];
  const [first, last] = [list[0], list.at(-1)];
  // Stops need not reach the ends, but the functions of a shading have to.
  if (first && first.at > 0) list.unshift({ ...first, at: 0 });
  if (last && last.at < 1) list.push({ ...last, at: 1 });
  const parts: string[] = [];
  const bounds: string[] = [];
  list.forEach((stop, i) => {
    const next = list[i + 1];
    // Two stops in one place are a hard edge. Nothing lies between them.
    if (!next || next.at - stop.at < 1e-6) return;
    if (parts.length) bounds.push(plain(stop.at, 6));
    parts.push(
      `<< /FunctionType 2 /Domain [0 1] /C0 [${value(stop)}] /C1 [${value(next)}] /N 1 >>`,
    );
  });
  const ramp =
    parts.length === 1
      ? parts[0]
      : `<< /FunctionType 3 /Domain [0 1] /Functions [${parts.join(' ')}] /Bounds [${bounds.join(' ')}] /Encode [${parts.map(() => '0 1').join(' ')}] >>`;
  const [kind, coords] = type === 'linear' ? [2, '0 0 1 0'] : [3, '0 0 0 0 0 1'];
  return `<< /Type /Pattern /PatternType 2 /Matrix [${matrixText(matrix)}] /Shading << /ShadingType ${kind} /ColorSpace /${space} /Coords [${coords}] /Extend [true true] /Function ${ramp} >> >>`;
}

async function imageObject(file: PdfFile, { width, height, data, jpeg }: Raster): Promise<number> {
  const head = `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8`;
  // A photograph kept as a JPEG goes in as it is. Unpacked it would be ten times as large.
  if (jpeg) return file.packed(`${head} /ColorSpace /DeviceRGB`, 'DCTDecode', jpeg);
  const count = width * height;
  const colours = new Uint8Array(count * 3);
  const alpha = new Uint8Array(count);
  let opaque = true;
  for (let i = 0; i < count; i++) {
    colours[i * 3] = data[i * 4] as number;
    colours[i * 3 + 1] = data[i * 4 + 1] as number;
    colours[i * 3 + 2] = data[i * 4 + 2] as number;
    alpha[i] = data[i * 4 + 3] as number;
    if (alpha[i] !== 255) opaque = false;
  }
  const mask = opaque ? 0 : await file.stream(`${head} /ColorSpace /DeviceGray`, alpha);
  return file.stream(`${head} /ColorSpace /DeviceRGB${mask ? ` /SMask ${mask} 0 R` : ''}`, colours);
}

function cropMarks({ width, height }: Scene, bleed: number, base: Matrix): string {
  const near = bleed + MARK_GAP;
  const far = near + MARK_LENGTH;
  const lines: string[] = ['q', `${matrixText(base)} cm`, '0 0 0 RG 0.1 w 0 J'];
  const line = (...points: number[]) => {
    const [ax, ay, bx, by] = points.map((value) => plain(value, 3));
    lines.push(`${ax} ${ay} m ${bx} ${by} l S`);
  };
  for (const x of [0, width]) {
    line(x, -near, x, -far);
    line(x, height + near, x, height + far);
  }
  for (const y of [0, height]) {
    line(-near, y, -far, y);
    line(width + near, y, width + far, y);
  }
  return [...lines, 'Q'].join('\n');
}

/** `color-dodge` is `ColorDodge` here. */
const modeOf = (blend: string) =>
  blend.replace(/(^|-)([a-z])/g, (_all, _dash, letter: string) => letter.toUpperCase());

const colour = (hex: string) =>
  toRgb(hex)
    .map((value) => plain(value, 4))
    .join(' ');

const matrixText = (matrix: Matrix) => matrix.map((value) => plain(value, 7)).join(' ');

/** UTF-16 with a byte order mark, as hexadecimal. Safe for any title. */
function pdfText(text: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${hex.toUpperCase()}>`;
}

async function deflate(data: string | Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
