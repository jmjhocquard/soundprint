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
  pins: Pins = {},
): Located {
  if (samePage(from, to)) return item;
  const { now, home } = item;
  const { page, was } = home && same(home.put, now) ? home : { page: from, was: now };
  if (samePage(page, to)) return { now: was };
  // The layout places it again, so there is nothing to work out or remember.
  if (strategy === 'reflow' && was.auto) return { now: was };
  const put =
    strategy === 'scale'
      ? scaled(was, page, to)
      : strategy === 'pin'
        ? pinned(was, page, to, pins)
        : reflowed(was, page, to, pins);
  return { now: put, home: { page, was, put } };
}

/** To the size of the new page first, then to its shape: a poster made a postcard keeps its looks. */
function reflowed(was: Geometry, from: PageSize, to: PageSize, pins: Pins): Geometry {
  const size = short(to) / short(from);
  if (size === 1) return pinned(was, from, to, pins);
  const alike = { width: from.width * size, height: from.height * size };
  return pinned(scaled(was, from, alike), alike, to, pins);
}

const samePage = (a: PageSize, b: PageSize) => a.width === b.width && a.height === b.height;
const short = ({ width, height }: PageSize) => Math.min(width, height);

/** Adding zero turns -0 into 0, which would not survive being saved as JSON. */
const plain = (value: number) => value + 0;

function scaled(was: Geometry, from: PageSize, to: PageSize): Geometry {
  const wide = to.width / from.width;
  const high = to.height / from.height;
  const size = short(to) / short(from);
  const { placement: at, sizes, across, down } = was;
  return {
    ...(at && {
      placement: {
        ...at,
        x: plain(at.x * wide),
        y: plain(at.y * high),
        width: at.width * size,
        height: at.height * size,
      },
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

function pinned(was: Geometry, from: PageSize, to: PageSize, pins: Pins): Geometry {
  const { placement: at, sizes, across, down } = was;
  const move = (value: number, before: number, after: number) =>
    follow(value, before, after, nearest(value, before - value, before));
  return {
    ...(at && { placement: pinnedPlacement(at, from, to, pins) }),
    ...(sizes && { sizes }),
    ...(across && { across: across.map((x) => move(x, from.width, to.width)) }),
    ...(down && { down: down.map((y) => move(y, from.height, to.height)) }),
  };
}

function pinnedPlacement(at: Placement, from: PageSize, to: PageSize, pins: Pins): Placement {
  const box = boundsOf(at);
  // Only an object that lies square to the page can be stretched along one of its sides.
  const square = at.turn % 90 === 0;
  const swapped = square && at.turn % 180 !== 0;
  const axis = (
    pin: Pin | undefined,
    centre: number,
    size: number,
    before: number,
    after: number,
  ) => {
    const start = centre - size / 2;
    const end = before - centre - size / 2;
    const spans = Math.max(Math.abs(start), Math.abs(end)) <= before * 0.12;
    let use = pin ?? (pins.elastic && spans ? 'both' : nearest(start, end, before));
    const stretched = after - start - end;
    // Squeezed to a sliver it would be lost, so it keeps its size instead.
    if (use === 'both' && (!square || stretched < size * 0.1)) use = 'middle';
    if (use === 'both') return { centre: plain(start + stretched / 2), size: stretched };
    return { centre: follow(centre, before, after, use), size };
  };
  const x = axis(pins.x, at.x, box.width, from.width, to.width);
  const y = axis(pins.y, at.y, box.height, from.height, to.height);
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
