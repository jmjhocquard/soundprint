/** Page changes. Lengths are millimetres, and the origin is the top left of the trimmed sheet. */

export interface PageSize {
  width: number;
  height: number;
}

export interface Placement {
  /** Centre. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Clockwise, in degrees. */
  turn: number;
  flipX: boolean;
  flipY: boolean;
}

/** Everything about an object, or about the page's own guides, that a page change may touch. */
export interface Geometry {
  placement?: Placement;
  /** Lengths that grow with the object: type size, stroke, line unit, margins. */
  sizes?: Readonly<Record<string, number>>;
  /** Positions of upright and level guides. */
  across?: readonly number[];
  down?: readonly number[];
  /** Placed by the layout. Its placement here is only where the layout last put it. */
  auto?: boolean;
}

export type Pin = 'start' | 'middle' | 'end' | 'both';
export interface Pins {
  /** Left out, the nearest edge or the middle is used. */
  x?: Pin;
  y?: Pin;
  /** May be stretched when it reaches from edge to edge. */
  elastic?: boolean;
}

/** What the pins of one object leave open. */
export interface Hold {
  pins?: Pins | undefined;
  /** A surface, such as a picture: while it reaches from edge to edge it goes on doing so. */
  surface?: boolean;
  /** The box and the pins of the group it is in, which moves as one. */
  among?: { box: Box; pins?: Pins | undefined } | undefined;
  /** Brings the result within what the new page allows. */
  limit?: (put: Geometry, was: Geometry, page: PageSize) => Geometry;
}

/** Edges on the page. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type Strategy = 'scale' | 'pin' | 'reflow';

/**
 * Where something was last placed by a person, and what the latest page change
 * made of it. While `put` is still what the object has, nobody has touched it since.
 */
export interface Home {
  page: PageSize;
  was: Geometry;
  put: Geometry;
}

export interface Located {
  now: Geometry;
  home?: Home;
}

/** The page something was last edited on, and what it was there. */
export function originOf(
  { now, home }: Located,
  from: PageSize,
): { page: PageSize; was: Geometry } {
  return home && same(home.put, now) ? home : { page: from, was: now };
}

/**
 * Moves one object to another page. The result is always worked out from the
 * page it was last edited on, never from the page before. So going back is
 * exact, the way taken makes no difference, and nothing drifts.
 *
 * An object the layout places must come with its present placement filled in.
 */
export function changePage(
  item: Located,
  from: PageSize,
  to: PageSize,
  strategy: Strategy,
  hold: Hold = {},
): Located {
  if (samePage(from, to)) return item;
  const { page, was } = originOf(item, from);
  if (samePage(page, to)) return { now: was };
  // The layout places it again, so there is nothing to work out or remember.
  if (strategy === 'reflow' && was.auto) return { now: was };
  const free =
    strategy === 'scale'
      ? scaled(was, page, to, hold)
      : strategy === 'pin'
        ? pinned(was, page, to, hold)
        : reflowed(was, page, to, hold);
  const put = hold.limit?.(free, was, page) ?? free;
  return { now: put, home: { page, was, put } };
}

/** To the size of the new page first, then to its shape: a poster made a postcard keeps its looks. */
function reflowed(was: Geometry, from: PageSize, to: PageSize, hold: Hold): Geometry {
  const size = short(to) / short(from);
  if (size === 1) return pinned(was, from, to, hold);
  const alike = { width: from.width * size, height: from.height * size };
  const { among } = hold;
  const box = among && {
    ...{ left: among.box.left * size, right: among.box.right * size },
    ...{ top: among.box.top * size, bottom: among.box.bottom * size },
  };
  return pinned(scaled(was, from, alike), alike, to, {
    ...hold,
    ...(box && { among: { ...among, box } }),
  });
}

export const samePage = (a: PageSize, b: PageSize) => a.width === b.width && a.height === b.height;
const short = ({ width, height }: PageSize) => Math.min(width, height);

/** Adding zero turns -0 into 0, which would not survive being saved as JSON. */
const plain = (value: number) => value + 0;

function scaled(was: Geometry, from: PageSize, to: PageSize, hold: Hold = {}): Geometry {
  const wide = to.width / from.width;
  const high = to.height / from.height;
  const size = short(to) / short(from);
  const { placement: at, sizes, across, down } = was;
  return {
    ...(at && {
      placement: scaledPlacement(at, from, wide, high, size, hold),
    }),
    ...(sizes && {
      sizes: Object.fromEntries(
        Object.entries(sizes).map(([name, value]) => [name, plain(value * size)]),
      ),
    }),
    ...(across && { across: across.map((x) => plain(x * wide)) }),
    ...(down && { down: down.map((y) => plain(y * high)) }),
  };
}

function scaledPlacement(
  at: Placement,
  from: PageSize,
  wide: number,
  high: number,
  size: number,
  hold: Hold,
): Placement {
  const { box } = hold.among ?? {};
  const { square, swapped } = lie(at);
  const { width, height } = boundsOf(at);
  const kept = { width: at.width * size, height: at.height * size };
  const axis = (
    way: 'x' | 'y',
    centre: number,
    length: number,
    page: number,
    by: number,
    [low, high]: readonly [number | undefined, number | undefined],
  ) => {
    if (square && stretches(way, centre, length, page, hold)) {
      return { centre: plain(centre * by), length: length * by };
    }
    const grown = { length: length * size };
    // A group keeps its own proportions, so its parts move with its middle.
    if (low !== undefined && high !== undefined) {
      const middle = (low + high) / 2;
      return { ...grown, centre: plain(middle * by + (centre - middle) * size) };
    }
    if (hold.surface) {
      // What runs off one edge goes on doing so, or a strip of paper would show there.
      const start = centre - length / 2;
      const end = page - centre - length / 2;
      const [first, last] = [start <= page * EDGE, end <= page * EDGE];
      if (first && !last) return { ...grown, centre: plain(centre * size) };
      if (last && !first) return { ...grown, centre: plain(page * by - (page - centre) * size) };
    }
    return { ...grown, centre: plain(centre * by) };
  };
  const x = axis('x', at.x, width, from.width, wide, [box?.left, box?.right]);
  const y = axis('y', at.y, height, from.height, high, [box?.top, box?.bottom]);
  if (x.length !== width * size) kept[swapped ? 'height' : 'width'] = x.length;
  if (y.length !== height * size) kept[swapped ? 'width' : 'height'] = y.length;
  return { ...at, x: x.centre, y: y.centre, ...kept };
}

/** Rounding must not decide whether something reaches an edge, and nobody sees a thousandth. */
const EDGE = 0.001;

/** Only an object that lies square to the page can be stretched along one of its sides. */
const lie = ({ turn }: Placement) => {
  const square = turn % 90 === 0;
  return { square, swapped: square && turn % 180 !== 0 };
};

/** Whether an object is held at both edges of the page along one axis. */
function stretches(
  axis: 'x' | 'y',
  centre: number,
  size: number,
  page: number,
  { pins, surface }: Hold,
): boolean {
  const pin = pins?.[axis];
  if (pin) return pin === 'both';
  const start = centre - size / 2;
  const end = page - centre - size / 2;
  if (surface && Math.max(start, end) <= page * EDGE) return true;
  return pins?.elastic === true && Math.max(Math.abs(start), Math.abs(end)) <= page * 0.12;
}

function pinned(was: Geometry, from: PageSize, to: PageSize, hold: Hold): Geometry {
  const { placement: at, sizes, across, down } = was;
  const move = (value: number, before: number, after: number) =>
    follow(value, before, after, nearest(value, before - value, before));
  return {
    ...(at && { placement: pinnedPlacement(at, from, to, hold) }),
    ...(sizes && { sizes }),
    ...(across && { across: across.map((x) => move(x, from.width, to.width)) }),
    ...(down && { down: down.map((y) => move(y, from.height, to.height)) }),
  };
}

function pinnedPlacement(at: Placement, from: PageSize, to: PageSize, hold: Hold): Placement {
  const box = boundsOf(at);
  const { square, swapped } = lie(at);
  const { pins, among } = hold;
  const axis = (way: 'x' | 'y', centre: number, size: number, before: number, after: number) => {
    const start = centre - size / 2;
    const end = before - centre - size / 2;
    const stretched = after - start - end;
    if (stretches(way, centre, size, before, hold)) {
      // Squeezed to a sliver it would be lost, so it keeps its size instead.
      if (!square || stretched < size * 0.1) {
        return { centre: follow(centre, before, after, 'middle'), size };
      }
      return { centre: plain(start + stretched / 2), size: stretched };
    }
    const own = pins?.[way] ?? among?.pins?.[way];
    const near = among
      ? way === 'x'
        ? nearest(among.box.left, before - among.box.right, before)
        : nearest(among.box.top, before - among.box.bottom, before)
      : nearest(start, end, before);
    // A group is never stretched, so held at both edges it stays in the middle.
    const use = own === 'both' ? 'middle' : (own ?? near);
    return { centre: follow(centre, before, after, use), size };
  };
  const x = axis('x', at.x, box.width, from.width, to.width);
  const y = axis('y', at.y, box.height, from.height, to.height);
  const kept = { width: at.width, height: at.height };
  if (x.size !== box.width) kept[swapped ? 'height' : 'width'] = x.size;
  if (y.size !== box.height) kept[swapped ? 'width' : 'height'] = y.size;
  return { ...at, x: x.centre, y: y.centre, ...kept };
}

/** The edge with less room before it, or the middle when both have about the same. */
function nearest(start: number, end: number, page: number): Exclude<Pin, 'both'> {
  if (Math.abs(start - end) < page * 0.1) return 'middle';
  return start < end ? 'start' : 'end';
}

function follow(value: number, before: number, after: number, pin: Exclude<Pin, 'both'>): number {
  if (pin === 'start') return plain(value);
  if (pin === 'end') return plain(after - (before - value));
  return plain(after / 2 + (value - before / 2));
}

/** Size of the upright box around a turned one. */
export function boundsOf({ width, height, turn }: Placement): PageSize {
  if (turn % 180 === 0) return { width, height };
  if (turn % 90 === 0) return { width: height, height: width };
  const angle = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  return { width: width * cos + height * sin, height: width * sin + height * cos };
}

/** Deep equality of plain JSON values. A key set to undefined counts as missing. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [one, two] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(one), ...Object.keys(two)])].every((key) =>
    same(one[key], two[key]),
  );
}
