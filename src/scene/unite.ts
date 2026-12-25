import { Clipper64, ClipType, FillRule, type Path64, type Paths64 } from 'clipper2-ts';
import { type Outline, pointsOf } from '../text/path.ts';

/**
 * Letters of variable fonts are drawn from parts that lie over each other, and
 * letters of a script run into their neighbours. Filled, nobody sees it. With an
 * outline the hidden edges show. This leaves only the edge of the whole.
 *
 * Clipper works with straight lines. Each of its points remembers which curve it
 * came from, so the curves themselves come back afterwards, cut where they were
 * crossed. Nothing is made of little lines but the last step up to a crossing.
 */
type Point = readonly [number, number];

/** A line or curve of a contour. */
interface Piece {
  /** Start, handles and end. */
  points: readonly Point[];
  steps: number;
}
/** Where on a contour a point lies: at a step of a piece. */
interface Spot {
  piece: Piece;
  step: number;
}
interface Vertex {
  at: Point;
  /** Two of them where one piece ends and the next one starts. */
  spots: readonly Spot[];
}

const [MOVE, LINE, QUAD, CUBIC, CLOSE] = [0, 1, 2, 3, 4] as const;
/** What Clipper calculates with, as parts of the tolerance. Whole numbers only. */
const GRID = 16;
const MOST_STEPS = 500;

const between = ([ax, ay]: Point, [bx, by]: Point, t: number): Point => [
  ax + (bx - ax) * t,
  ay + (by - ay) * t,
];

/** A curve cut in two. Works for any number of handles. */
function split(points: readonly Point[], t: number): [Point[], Point[]] {
  const [first, second]: [Point[], Point[]] = [[], []];
  let row = [...points];
  while (row.length > 0) {
    first.push(row[0] as Point);
    second.unshift(row.at(-1) as Point);
    row = row.slice(1).map((point, i) => between(row[i] as Point, point, t));
  }
  return [first, second];
}

/** The part of a piece from one step to another, backwards when the second comes first. */
function partOf({ points, steps }: Piece, from: number, to: number): readonly Point[] {
  if (from > to) return partOf({ points, steps }, to, from).toReversed();
  const [a, b] = [from / steps, to / steps];
  const start = b < 1 ? split(points, b)[0] : points;
  return a > 0 ? split(start, a / b)[1] : start;
}

/** Into how many straight steps a curve goes, for none of them to leave it by more. */
function stepsOf(points: readonly Point[], tolerance: number): number {
  // How sharply it bends: the second difference of its points.
  let bend = 0;
  for (let i = 2; i < points.length; i++) {
    const [[ax, ay], [bx, by], [cx, cy]] = points.slice(i - 2, i + 1) as [Point, Point, Point];
    bend = Math.max(bend, Math.hypot(ax - 2 * bx + cx, ay - 2 * by + cy));
  }
  const degree = points.length - 1;
  const steps = Math.ceil(Math.sqrt((degree * (degree - 1) * bend) / (8 * tolerance)));
  return Math.max(degree > 1 ? 2 : 1, Math.min(MOST_STEPS, steps));
}

/** The contours of an outline, each a closed ring of pieces. */
function contoursOf(outline: Outline, tolerance: number): Piece[][] {
  const contours: Piece[][] = [];
  let pieces: Piece[] = [];
  let [start, pen]: [Point, Point] = [
    [0, 0],
    [0, 0],
  ];
  const add = (points: readonly Point[]) => {
    const [ax, ay] = points[0] as Point;
    pen = points.at(-1) as Point;
    if (points.every(([x, y]) => x === ax && y === ay)) return;
    pieces.push({ points, steps: stepsOf(points, tolerance) });
  };
  const close = () => {
    add([pen, start]);
    if (pieces.length > 0) contours.push(pieces);
    pieces = [];
  };
  for (let i = 0; i < outline.length; ) {
    const command = outline[i++] as number;
    const points = Array.from(
      { length: pointsOf(command) },
      (): Point => [outline[i++] as number, outline[i++] as number],
    );
    if (command === MOVE) {
      close();
      [start] = points as [Point];
      pen = start;
    } else if (command === CLOSE) close();
    else add([pen, ...points]);
  }
  close();
  return contours;
}

function verticesOf(pieces: readonly Piece[]): Vertex[] {
  const vertices: Vertex[] = [];
  for (const [i, piece] of pieces.entries()) {
    const before = pieces.at(i - 1) as Piece;
    const { points, steps } = piece;
    for (let step = 0; step < steps; step++) {
      const at =
        step === 0 ? (points[0] as Point) : (split(points, step / steps)[0].at(-1) as Point);
      const spots = [{ piece, step }];
      if (step === 0) spots.push({ piece: before, step: before.steps });
      vertices.push({ at, spots });
    }
  }
  return vertices;
}

/** Twice the area that lies in rings, with its sign. */
function areaOf(rings: Paths64): number {
  let sum = 0;
  for (const ring of rings) {
    let last = ring.at(-1);
    for (const point of ring) {
      if (last) sum += last.x * point.y - point.x * last.y;
      last = point;
    }
  }
  return sum;
}

/** One stretch of a ring: part of a piece, or a line where a crossing was. */
interface Stretch {
  spot: Spot | null;
  to: number;
  end: Point;
}

/** The piece that leads from one point to the next, if one does. */
function stretchOf(a: Vertex, b: Vertex): Stretch {
  for (const spot of a.spots) {
    const next = b.spots.find(
      ({ piece, step }) => piece === spot.piece && Math.abs(step - spot.step) === 1,
    );
    if (next) return { spot, to: next.step, end: b.at };
  }
  return { spot: null, to: 0, end: b.at };
}

/** The second stretch goes on where the first one ended, along the same piece. */
const goesOn = (a: Stretch, b: Stretch): boolean =>
  a.spot !== null &&
  b.spot !== null &&
  a.spot.piece === b.spot.piece &&
  a.to === b.spot.step &&
  Math.sign(a.to - a.spot.step) === Math.sign(b.to - b.spot.step);

function draw(out: number[], ring: readonly Vertex[]): void {
  const stretches = ring.map((vertex, i) =>
    stretchOf(vertex, ring[(i + 1) % ring.length] as Vertex),
  );
  // Starts where a piece starts, or the first curve would be drawn in two parts.
  const first = Math.max(
    0,
    stretches.findIndex((stretch, i) => !goesOn(stretches.at(i - 1) as Stretch, stretch)),
  );
  const joined: Stretch[] = [];
  for (let i = 0; i < stretches.length; i++) {
    const stretch = stretches[(first + i) % stretches.length] as Stretch;
    const last = joined.at(-1);
    if (last && goesOn(last, stretch)) {
      last.to = stretch.to;
      last.end = stretch.end;
    } else joined.push({ ...stretch });
  }
  out.push(MOVE, ...(ring[first] as Vertex).at);
  for (const { spot, to, end } of joined) {
    if (!spot || spot.piece.points.length === 2) out.push(LINE, ...end);
    else {
      const part = partOf(spot.piece, spot.step, to).slice(1);
      out.push(part.length === 2 ? QUAD : CUBIC, ...part.flat());
    }
  }
  out.push(CLOSE);
}

/**
 * The outline of everything an outline covers. It is handed back as it is when no
 * part of it lies over another. `tolerance` is how far a crossing may be from its place.
 */
export function unite(outline: Outline, tolerance: number): Outline {
  const contours = contoursOf(outline, tolerance);
  if (contours.length === 0) return outline;
  const scale = GRID / tolerance;
  const vertices: Vertex[] = [];
  const rings: Paths64 = contours.map((pieces) =>
    verticesOf(pieces).map((vertex) => {
      const [x, y] = vertex.at;
      // Clipper marks what it finds itself with 0.
      return { x: Math.round(x * scale), y: Math.round(y * scale), z: vertices.push(vertex) };
    }),
  );
  const clipper = new Clipper64();
  // Without this the marks would be lost.
  clipper.zCallback = () => {};
  clipper.addSubject(rings);
  const found: Paths64 = [];
  if (!clipper.execute(ClipType.Union, FillRule.NonZero, found)) return outline;

  // As many rings, no crossings and the same area: nothing lay over anything.
  const [before, after] = [Math.abs(areaOf(rings)), Math.abs(areaOf(found))];
  const crossed = found.some((ring) => ring.some(({ z }) => !z));
  if (!crossed && found.length === rings.length && Math.abs(before - after) <= before * 1e-6) {
    return outline;
  }
  const out: number[] = [];
  for (const ring of found) {
    if (ring.length > 2)
      draw(
        out,
        ring.map((point) => vertexOf(point, vertices, scale)),
      );
  }
  return out;
}

const vertexOf = (
  { x, y, z }: Path64[number],
  vertices: readonly Vertex[],
  scale: number,
): Vertex => (z ? vertices[z - 1] : undefined) ?? { at: [x / scale, y / scale], spots: [] };
