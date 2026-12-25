import type { Curve, ShapeObject } from '../doc/types.ts';
import type { BlockLine, TextBlock } from '../text/layout.ts';
import { type Outline, pointsOf } from '../text/path.ts';
import { unite } from './unite.ts';

/** Distance of the handles that make four curves read as a circle. */
const KAPPA = 0.5522847498;
const [MOVE, LINE, QUAD, CUBIC, CLOSE] = [0, 1, 2, 3, 4] as const;
const COMMANDS = { M: MOVE, L: LINE, Q: QUAD, C: CUBIC, Z: CLOSE } as const;

/** Every point of an outline, moved by a function. */
export function mapOutline(
  outline: Outline,
  move: (x: number, y: number) => readonly [number, number],
): number[] {
  const out: number[] = [];
  for (let i = 0; i < outline.length; ) {
    const command = outline[i++] as number;
    out.push(command);
    for (let p = pointsOf(command); p > 0; p--) {
      out.push(...move(outline[i++] as number, outline[i++] as number));
    }
  }
  return out;
}

/** The points of an outline. Handles of curves count too, so its bounds are never too small. */
export function eachPoint(outline: Outline, visit: (x: number, y: number) => void): void {
  for (let i = 0; i < outline.length; ) {
    for (let p = pointsOf(outline[i++] as number); p > 0; p--) {
      visit(outline[i++] as number, outline[i++] as number);
    }
  }
}

/** A thousand times the box of a path. Files for print cannot write numbers of any size. */
const FARTHEST = 1e6;

/** Reads absolute M, L, Q, C and Z. Null when it is anything else. */
export function readPath(d: string): Outline | null {
  if (!/^\s*M/.test(d) || /[^MLQCZ\d\s,.eE+-]/.test(d)) return null;
  const out: number[] = [];
  for (const [, letter, rest] of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const command = COMMANDS[letter as keyof typeof COMMANDS];
    const numbers = (rest ?? '')
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    const size = pointsOf(command) * 2;
    if (!numbers.every((value) => Math.abs(value) <= FARTHEST)) return null;
    if (size === 0 ? numbers.length > 0 : numbers.length === 0 || numbers.length % size) {
      return null;
    }
    if (size === 0) out.push(command);
    for (let i = 0; i < numbers.length; i += size) {
      // More pairs after a move are lines.
      out.push(command === MOVE && i > 0 ? LINE : command, ...numbers.slice(i, i + size));
    }
  }
  return out;
}

/** The way back from `readPath`. */
export function writePath(outline: Outline): string {
  let d = '';
  for (let i = 0; i < outline.length; ) {
    const command = outline[i++] as number;
    const n = pointsOf(command) * 2;
    const numbers = outline.slice(i, i + n).map((value) => Math.round(value * 1000) / 1000);
    d += 'MLQCZ'[command] + numbers.join(' ');
    i += n;
  }
  return d;
}

const corners = (points: readonly (readonly [number, number])[], closed: boolean): Outline => [
  ...points.flatMap(([x, y], i) => [i === 0 ? MOVE : LINE, x, y]),
  ...(closed ? [CLOSE] : []),
];

/** Corners on the ellipse of a box, the first one at the top. */
function around(count: number, width: number, height: number, inner = 1): [number, number][] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    const reach = i % 2 ? inner : 1;
    return [
      (width / 2) * (1 + Math.cos(angle) * reach),
      (height / 2) * (1 + Math.sin(angle) * reach),
    ];
  });
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** A shape in millimetres from the corner of its own box. */
export function shapeOutline(object: ShapeObject, width: number, height: number): Outline {
  switch (object.shape) {
    case 'rect': {
      const r = clamp(object.corner ?? 0, 0, Math.min(width, height) / 2);
      if (r === 0) return [MOVE, 0, 0, LINE, width, 0, LINE, width, height, LINE, 0, height, CLOSE];
      const k = r * (1 - KAPPA);
      const [w, h] = [width, height];
      return [
        ...[MOVE, r, 0, LINE, w - r, 0, CUBIC, w - k, 0, w, k, w, r],
        ...[LINE, w, h - r, CUBIC, w, h - k, w - k, h, w - r, h],
        ...[LINE, r, h, CUBIC, k, h, 0, h - k, 0, h - r],
        ...[LINE, 0, r, CUBIC, 0, k, k, 0, r, 0, CLOSE],
      ];
    }
    case 'ellipse':
      return [...arc(width, height, 0, 360), CLOSE];
    case 'arc':
      return arc(width, height, 0, clamp(object.inner ?? 180, 1, 360));
    case 'line':
      return [MOVE, 0, height / 2, LINE, width, height / 2];
    case 'polygon':
      return corners(around(clamp(Math.round(object.points ?? 6), 3, 60), width, height), true);
    case 'star': {
      const tips = clamp(Math.round(object.points ?? 5), 3, 60);
      return corners(around(tips * 2, width, height, clamp(object.inner ?? 0.45, 0.02, 1)), true);
    }
    case 'path': {
      const outline = readPath(object.path ?? '');
      if (!outline) return [];
      return mapOutline(outline, (x, y) => [(x / 1000) * width, (y / 1000) * height]);
    }
  }
}

/** Part of the ellipse of a box, clockwise from the top, in degrees. */
function arc(width: number, height: number, from: number, sweep: number): Outline {
  const [rx, ry] = [width / 2, height / 2];
  const parts = Math.ceil(sweep / 90);
  const step = ((sweep / parts) * Math.PI) / 180;
  const k = (4 / 3) * Math.tan(step / 4);
  const at = (angle: number, handle = 0): [number, number] => [
    rx * (1 + Math.cos(angle) - handle * Math.sin(angle)),
    ry * (1 + Math.sin(angle) + handle * Math.cos(angle)),
  ];
  let angle = ((from - 90) * Math.PI) / 180;
  const out: number[] = [MOVE, ...at(angle)];
  for (let i = 0; i < parts; i++) {
    out.push(CUBIC, ...at(angle, k), ...at(angle + step, -k), ...at(angle + step));
    angle += step;
  }
  return out;
}

/**
 * How much of what lies over each other becomes one: nothing, the parts of each
 * letter, or letters that touch as well.
 */
export type Unity = 'none' | 'letters' | 'words';

/** Of the size of the type. At 300 mm that is 0.03 mm, and only where edges cross. */
const FINE = 1e-4;

const drawn = new WeakMap<TextBlock, Map<Unity, Outline>>();

/** The letters of a text, in millimetres from the corner of its box. */
export function textOutline(block: TextBlock, unity: Unity = 'none'): Outline {
  const known = drawn.get(block) ?? new Map<Unity, Outline>();
  drawn.set(block, known);
  let outline = known.get(unity);
  if (!outline) {
    const out: number[] = [];
    // The same for every line, and long to work out for a drawn one.
    const track = block.curve && trackOf(block, block.curve);
    for (const line of block.lines) traceLine(out, line, block, unity, track);
    outline = unity === 'words' ? unite(out, block.size * FINE) : out;
    known.set(unity, outline);
  }
  return outline;
}

const united = new WeakMap<BlockLine['glyphs'][number]['cut'], Map<number, Outline>>();

/** The outline of a letter without edges inside it, in the units of its font. */
function letterOf({ cut, id }: BlockLine['glyphs'][number]): Outline {
  const letters = united.get(cut) ?? new Map<number, Outline>();
  united.set(cut, letters);
  let outline = letters.get(id);
  if (!outline) {
    outline = unite(cut.outline(id), cut.upem * FINE);
    letters.set(id, outline);
  }
  return outline;
}

/** Appends the outline of a glyph with its own origin at (x, y), turned by an angle given as its cosine and sine. */
function traceGlyph(
  out: number[],
  outline: Outline,
  scale: number,
  [x, y, cos, sin]: readonly [number, number, number, number],
) {
  for (let i = 0; i < outline.length; ) {
    const command = outline[i++] as number;
    out.push(command);
    for (let p = pointsOf(command); p > 0; p--) {
      const px = (outline[i++] as number) * scale;
      const py = -(outline[i++] as number) * scale;
      out.push(x + px * cos - py * sin, y + px * sin + py * cos);
    }
  }
}

function traceLine(
  out: number[],
  line: BlockLine,
  block: TextBlock,
  unity: Unity,
  track: Track | undefined,
): void {
  const { size, curve } = block;
  const trace = (glyph: BlockLine['glyphs'][number], place: Parameters<typeof traceGlyph>[3]) => {
    const { cut, id } = glyph;
    // Words are united as a whole, which takes care of the letters as well.
    const outline = unity === 'letters' ? letterOf(glyph) : cut.outline(id);
    traceGlyph(out, outline, size / cut.upem, place);
  };
  if (!curve || !track) {
    for (const glyph of line.glyphs) {
      trace(glyph, [line.x + glyph.x * size, line.y + glyph.y * size, 1, 0]);
    }
    return;
  }
  const lift = curve.kind === 'arc' ? 0 : (curve.lift ?? 0);
  // Later lines run beside the first one, on the side a reader expects them.
  const down = line.y - (block.lines[0]?.y ?? 0);
  for (const glyph of line.glyphs) {
    const half = (glyph.advance * size) / 2;
    const middle = glyph.x * size + half - line.width / 2;
    const { x, y, cos, sin } = track(middle);
    const [dx, dy] = [-half, (glyph.y - lift) * size + down];
    trace(glyph, [x + dx * cos - dy * sin, y + dx * sin + dy * cos, cos, sin]);
  }
}

/** A place on a curve and the direction it runs in, by the distance from the middle of the text. */
type Track = (along: number) => { x: number; y: number; cos: number; sin: number };

function trackOf(block: TextBlock, curve: Curve): Track {
  if (curve.kind === 'arc') return bow(block, curve.bend);
  const { width, height } = block.box;
  const line =
    curve.kind === 'circle'
      ? [...arc(width, height, 0, 360), CLOSE]
      : mapOutline(readPath(curve.path) ?? [], (x, y) => [(x / 1000) * width, (y / 1000) * height]);
  return follow(line, curve.kind === 'circle' ? curve.at / 360 : curve.at, curve.inside);
}

/** Steps each curve of a line is measured in. A quarter of a circle turns by half a degree in one. */
const STEPS = 180;
/** Of all curves of a line together. One of many short curves needs fewer for each. */
const MOST_STEPS = 60_000;

/** The points of the first contour of an outline, close enough together to walk along. */
function walk(outline: Outline): { points: [number, number][]; closed: boolean } {
  const points: [number, number][] = [];
  let closed = false;
  let curves = 0;
  for (let i = 0; i < outline.length; ) {
    const n = pointsOf(outline[i++] as number);
    if (n > 1) curves++;
    i += n * 2;
  }
  const steps = Math.max(4, Math.min(STEPS, Math.floor(MOST_STEPS / Math.max(1, curves))));
  const add = (x: number, y: number) => {
    const last = points.at(-1);
    if (!last || last[0] !== x || last[1] !== y) points.push([x, y]);
  };
  for (let i = 0; i < outline.length && !closed; ) {
    const command = outline[i++] as number;
    if (command === MOVE && points.length > 0) break;
    const n = pointsOf(command) * 2;
    const own = outline.slice(i, i + n);
    i += n;
    if (command === CLOSE) {
      closed = true;
      const [first] = points;
      if (first) add(...first);
    } else if (command === MOVE || command === LINE) add(...(own as [number, number]));
    else {
      const [x, y] = points.at(-1) ?? [0, 0];
      const all = [x, y, ...own];
      for (let step = 1; step <= steps; step++) add(...onCurve(all, step / steps));
    }
  }
  return { points, closed };
}

/** A point of a curve, given as the numbers of its two, three or four points. */
function onCurve(numbers: readonly number[], t: number): [number, number] {
  let row = numbers;
  while (row.length > 2) {
    row = row.slice(2).map((value, i) => (row[i] as number) * (1 - t) + value * t);
  }
  return row as [number, number];
}

/** How far along a line each of its points is. */
function lengthsOf(points: readonly [number, number][]): number[] {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]] as [[number, number], [number, number]];
    lengths.push((lengths[i - 1] as number) + Math.hypot(bx - ax, by - ay));
  }
  return lengths;
}

/** The length of the first contour of an outline. */
export const lineLength = (outline: Outline): number => lengthsOf(walk(outline).points).at(-1) ?? 0;

/** How far along the first contour its highest point is once it is placed, as a share of its length. */
export function topOf(
  outline: Outline,
  placed: (x: number, y: number) => [number, number],
): number {
  const { points } = walk(outline);
  const lengths = lengthsOf(points);
  const whole = lengths.at(-1) ?? 0;
  if (whole === 0) return 0;
  const seen = points.map(([x, y]) => placed(x, y));
  const top = Math.min(...seen.map(([, y]) => y));
  const near = 1e-6 * whole;
  // The whole upper edge can be the highest. Its middle is the place then.
  const flat = (i: number) => (seen[i]?.[1] ?? Infinity) - top < near;
  const first = seen.findIndex((_, i) => flat(i));
  let last = first;
  while (flat(last + 1)) last++;
  return ((lengths[first] as number) + (lengths[last] as number)) / 2 / whole;
}

/** Along a line, with the middle of the text at a share of its length. */
function follow(outline: Outline, at: number, inside: boolean): Track {
  const { points, closed } = walk(outline);
  const lengths = lengthsOf(points);
  const whole = lengths.at(-1) as number;
  const [x = 0, y = 0] = points[0] ?? [];
  // A box without any size still has to give an answer.
  if (points.length < 2) return (along) => ({ x: x + along, y, cos: 1, sin: 0 });
  // Inside, the text runs the other way round, so that it stands on the line from within.
  const way = inside ? -1 : 1;
  return (along) => {
    let wanted = at * whole + way * along;
    if (closed) wanted = ((wanted % whole) + whole) % whole;
    let [low, high] = [0, points.length - 1];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if ((lengths[middle] as number) <= wanted) low = middle;
      else high = middle;
    }
    // Before the start and after the end the line goes straight on.
    const [[ax, ay], [bx, by]] = [points[low], points[high]] as [
      [number, number],
      [number, number],
    ];
    const from = lengths[low] as number;
    const span = (lengths[high] as number) - from;
    const [cos, sin] = [(bx - ax) / span, (by - ay) / span];
    const rest = wanted - from;
    return { x: ax + cos * rest, y: ay + sin * rest, cos: cos * way, sin: sin * way };
  };
}

/** Bent into part of a circle: up to a half circle at 100, a straight line at 0. */
function bow({ box, lines, size }: TextBlock, bend: number): Track {
  const reach = Math.max(...lines.map(({ width }) => width), size * 0.1);
  const sweep = (clamp(bend, -100, 100) / 100) * Math.PI;
  const middle = box.width / 2;
  if (Math.abs(sweep) < 1e-4) {
    return (along) => ({ x: middle + along, y: lines[0]?.y ?? 0, cos: 1, sin: 0 });
  }
  const radius = reach / sweep;
  const rise = Math.abs(radius * (1 - Math.cos(sweep / 2)));
  // The bow as a whole sits in the middle of the box.
  const top = (box.height - rise) / 2 + (lines[0]?.y ?? 0) / 2;
  const crown = sweep > 0 ? top : top + rise;
  return (along) => {
    const angle = along / radius;
    return {
      x: middle + radius * Math.sin(angle),
      y: crown + radius * (1 - Math.cos(angle)),
      cos: Math.cos(angle),
      sin: Math.sin(angle),
    };
  };
}
