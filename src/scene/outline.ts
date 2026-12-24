import type { ShapeObject } from '../doc/types.ts';
import { type Outline, pointsOf } from '../text/engine.ts';
import type { BlockLine, TextBlock } from '../text/layout.ts';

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
    if (!numbers.every(Number.isFinite)) return null;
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

const drawn = new WeakMap<TextBlock, Outline>();

/** The letters of a text, in millimetres from the corner of its box. */
export function textOutline(block: TextBlock): Outline {
  let outline = drawn.get(block);
  if (!outline) {
    const out: number[] = [];
    for (const line of block.lines) traceLine(out, line, block);
    outline = out;
    drawn.set(block, outline);
  }
  return outline;
}

/** Appends a glyph with its own origin at (x, y), turned by an angle given as its cosine and sine. */
function traceGlyph(
  out: number[],
  { cut, id }: BlockLine['glyphs'][number],
  size: number,
  [x, y, cos, sin]: readonly [number, number, number, number],
) {
  const outline = cut.outline(id);
  const scale = size / cut.upem;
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

function traceLine(out: number[], line: BlockLine, block: TextBlock): void {
  const { size, curve } = block;
  if (!curve) {
    for (const glyph of line.glyphs) {
      traceGlyph(out, glyph, size, [line.x + glyph.x * size, line.y + glyph.y * size, 1, 0]);
    }
    return;
  }
  const track = curve.kind === 'circle' ? ring(block, curve) : bow(block, curve.bend);
  // Later lines run beside the first one, on the side a reader expects them.
  const down = line.y - (block.lines[0]?.y ?? 0);
  for (const glyph of line.glyphs) {
    const half = (glyph.advance * size) / 2;
    const middle = glyph.x * size + half - line.width / 2;
    const { x, y, cos, sin } = track(middle);
    const [dx, dy] = [-half, glyph.y * size + down];
    traceGlyph(out, glyph, size, [x + dx * cos - dy * sin, y + dx * sin + dy * cos, cos, sin]);
  }
}

/** A place on a curve and the direction it runs in, by the distance from the middle of the text. */
type Track = (along: number) => { x: number; y: number; cos: number; sin: number };

function ring({ box }: TextBlock, { at, inside }: { at: number; inside: boolean }): Track {
  const [rx, ry] = [Math.max(box.width / 2, 1e-6), Math.max(box.height / 2, 1e-6)];
  // Distance along an ellipse has no formula, so it is added up in small steps.
  const STEPS = 720;
  const point = (i: number): [number, number] => {
    const angle = (i / STEPS) * Math.PI * 2 - Math.PI / 2;
    return [rx * (1 + Math.cos(angle)), ry * (1 + Math.sin(angle))];
  };
  const lengths = new Float64Array(STEPS + 1);
  for (let i = 1; i <= STEPS; i++) {
    const [[ax, ay], [bx, by]] = [point(i - 1), point(i)];
    lengths[i] = (lengths[i - 1] as number) + Math.hypot(bx - ax, by - ay);
  }
  const whole = lengths[STEPS] as number;
  const turn = ((((at % 360) + 360) % 360) / 360) * STEPS;
  const start = lengths[Math.round(turn)] as number;
  // Inside, the text runs the other way round, so that it stands on the ring from within.
  const way = inside ? -1 : 1;
  return (along) => {
    const wanted = (((start + way * along) % whole) + whole) % whole;
    let [low, high] = [0, STEPS];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if ((lengths[middle] as number) <= wanted) low = middle;
      else high = middle;
    }
    const span = (lengths[high] as number) - (lengths[low] as number);
    const share = span > 0 ? (wanted - (lengths[low] as number)) / span : 0;
    const angle = ((low + share) / STEPS) * Math.PI * 2 - Math.PI / 2;
    const [tx, ty] = [-rx * Math.sin(angle) * way, ry * Math.cos(angle) * way];
    const length = Math.hypot(tx, ty) || 1;
    return {
      x: rx * (1 + Math.cos(angle)),
      y: ry * (1 + Math.sin(angle)),
      cos: tx / length,
      sin: ty / length,
    };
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
