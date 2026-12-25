import { detach } from '../doc/detach.ts';
import {
  type Box,
  boundsOf,
  changePage,
  type Geometry,
  type Hold,
  originOf,
  type PageSize,
  type Strategy,
  same,
  samePage,
} from '../doc/page.ts';
import { LIMITS } from '../doc/read.ts';
import type { Doc, DocObject, Given, GroupObject, Guides, Leaf, ObjectHome } from '../doc/types.ts';
import { type Evaluated, leavesOf } from '../scene/evaluate.ts';
import { difference } from './adjust.ts';

/** Lengths of an object that grow with it. */
function sizesOf(object: Leaf): Record<string, number> {
  switch (object.kind) {
    case 'art':
      return { line: object.line, ...(object.slip !== undefined && { slip: object.slip }) };
    case 'text':
      return { size: object.style.size, strokeWidth: object.strokeWidth };
    case 'shape': {
      const { strokeWidth, corner } = object;
      return { strokeWidth, ...(corner !== undefined && { corner }) };
    }
    case 'texture':
      return { grain: object.grain };
    case 'image':
      return {};
  }
}

function withSizes<T extends Leaf>(object: T, sizes: Readonly<Record<string, number>> = {}): T {
  if (object.kind !== 'text') return { ...object, ...sizes };
  const { size = object.style.size, ...rest } = sizes;
  return { ...object, ...rest, style: { ...object.style, size } };
}

const geometryOf = (object: Leaf): Geometry => ({
  placement: object.place,
  sizes: sizesOf(object),
  ...(object.auto && { auto: true }),
});

/**
 * Keeps lengths within what a document may hold on the new page. A margin that
 * was wide enough for a poster would leave no room on a label.
 */
function limitFor(to: PageSize) {
  const short = Math.min(to.width, to.height);
  const long = Math.max(to.width, to.height);
  const far = LIMITS.length;
  const hold = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
  const near = (value: number) => hold(value, -far, far);
  return (
    { placement: at, sizes, across, down }: Geometry,
    was: Geometry,
    page: PageSize,
  ): Geometry => {
    const before = Math.min(page.width, page.height);
    /** Never a larger part of the sheet than it was, unless that part is small. */
    const part = (name: string, value: number, small: number) =>
      Math.min(value, short / 2, short * Math.max(small, (was.sizes?.[name] ?? 0) / before));
    const size = (name: string, value: number): number => {
      switch (name) {
        case 'margin':
        case 'safe':
          return part(name, value, 0.25);
        case 'gutter':
          return part(name, value, 0.04);
        case 'baseline':
          return value > 0 ? hold(value, long / 2000, long) : 0;
        case 'line':
          return hold(value, long / LIMITS.units, long);
        case 'slip':
          return hold(value, -short, short);
        case 'grain':
          return hold(value, short / 20_000, short);
        case 'size':
          return hold(value, 0.01, far);
        default:
          return hold(value, 0, far);
      }
    };
    return {
      ...(at && {
        placement: {
          ...{ ...at, x: near(at.x), y: near(at.y) },
          ...{ width: near(at.width), height: near(at.height) },
        },
      }),
      ...(sizes && {
        sizes: Object.fromEntries(
          Object.entries(sizes).map(([name, value]) => [name, size(name, value)]),
        ),
      }),
      ...(across && { across: across.map(near) }),
      ...(down && { down: down.map(near) }),
    };
  };
}

/** Kinds that can be pulled along one side without looking wrong. */
const isSurface = (object: Leaf): boolean =>
  object.kind === 'texture' ||
  object.kind === 'art' ||
  (object.kind === 'image' && object.fit !== 'contain') ||
  (object.kind === 'shape' && object.shape === 'rect');

/** What the layout wrote into an object besides its place. */
function givenTo(stored: Leaf, freed: Leaf): Given {
  const forward = difference(stored, freed) ?? {};
  const back = difference(freed, stored) ?? {};
  const tidy = (part: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(part)
        .filter(([key]) => key !== 'place' && key !== 'auto')
        .map(([key, value]) => [key, value ?? null]),
    );
  return { was: tidy(back), put: tidy(forward) };
}

/** Takes back what the layout wrote, except where a person has changed it since. */
function givenBack(object: Leaf, { was, put }: Given): Leaf {
  const out = { ...object } as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(was)) {
    if (key === 'style') {
      const style = { ...(out.style as Record<string, unknown>) };
      const wrote = put.style as Record<string, unknown>;
      for (const [part, old] of Object.entries(value as object)) {
        if (same(style[part], wrote[part])) style[part] = old;
      }
      out.style = style;
    } else if (same(out[key] ?? null, put[key])) {
      if (value === null) delete out[key];
      else out[key] = value;
    }
  }
  return out as unknown as Leaf;
}

/**
 * Gives the document another page, by one of the three strategies of ADR 0001.
 * Every object is worked out from the page it was last edited on.
 */
export function resizePage(
  doc: Doc,
  shown: Pick<Evaluated, 'objects'>,
  { width, height, format }: PageSize & { format: string },
  strategy: Strategy,
): Doc {
  const from: PageSize = { width: doc.page.width, height: doc.page.height };
  const to: PageSize = { width, height };
  const limit = limitFor(to);
  // Worked out for all at once, and only when something has to leave the layout.
  let loose: Map<string, Leaf> | undefined;
  const freed = (id: string) => {
    loose ??= new Map(
      leavesOf(detach(doc, new Set(shown.objects.keys()), shown).objects).map((o) => [o.id, o]),
    );
    return loose.get(id) as Leaf;
  };

  const seenAs = (object: Leaf) =>
    object.auto ? (shown.objects.get(object.id) ?? object) : object;
  const origins = new Map<string, ReturnType<typeof originOf>>();
  const originIn = (object: Leaf) => {
    let origin = origins.get(object.id);
    if (!origin) {
      const { home } = object;
      origin = originOf({ now: geometryOf(seenAs(object)), ...(home && { home }) }, from);
      origins.set(object.id, origin);
    }
    return origin;
  };
  const boxes = new Map<string, Box>();
  /** The box of a group on the page where a part of it was last edited. */
  const boxAround = (group: GroupObject, page: PageSize): Box => {
    const key = `${group.id} ${page.width} ${page.height}`;
    const known = boxes.get(key);
    if (known) return known;
    const parts = leavesOf(group.children).flatMap((leaf) => {
      const { page: own, was } = originIn(leaf);
      if (!was.placement || !samePage(own, page)) return [];
      const { x, y } = was.placement;
      const { width, height } = boundsOf(was.placement);
      return [
        { left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 },
      ];
    });
    const box = {
      left: Math.min(...parts.map(({ left }) => left)),
      right: Math.max(...parts.map(({ right }) => right)),
      top: Math.min(...parts.map(({ top }) => top)),
      bottom: Math.max(...parts.map(({ bottom }) => bottom)),
    };
    boxes.set(key, box);
    return box;
  };

  /** `group` is the outermost one, because that is what moves as one. */
  const each = (object: DocObject, group?: GroupObject): DocObject => {
    if (object.kind === 'group') {
      return { ...object, children: object.children.map((child) => each(child, group ?? object)) };
    }
    const before = object.home;
    const seen = seenAs(object);
    const hold: Hold = {
      pins: object.pins,
      surface: isSurface(seen),
      limit,
      ...(group && { among: { box: boxAround(group, originIn(object).page), pins: group.pins } }),
    };
    const { now, home } = changePage(
      { now: geometryOf(seen), ...(before && { home: before }) },
      from,
      to,
      strategy,
      hold,
    );
    if (now.auto && object.auto) return object;
    const { home: _, ...stored } = object.auto ? freed(object.id) : object;
    const place = now.placement ?? object.place;
    const next = { ...withSizes(stored as Leaf, now.sizes), place };
    if (now.auto) {
      const back = before?.given ? givenBack(next, before.given) : next;
      return { ...back, auto: true };
    }
    if (!home) return next;
    const given = object.auto
      ? givenTo(object, freed(object.id))
      : home.was === before?.was
        ? before.given
        : undefined;
    const kept: ObjectHome = { ...home, ...(given && { given }) };
    return { ...next, home: kept };
  };

  const { margin, safe } = doc.page;
  const { gutter, baseline } = doc.grid;
  const { across, down, home } = doc.guides;
  const lines = changePage(
    { now: { across, down, sizes: { margin, safe, gutter, baseline } }, ...(home && { home }) },
    from,
    to,
    strategy,
    { limit },
  );
  const sizes = lines.now.sizes ?? {};
  const guides: Guides = {
    across: lines.now.across ?? [],
    down: lines.now.down ?? [],
    ...(lines.home && { home: lines.home }),
  };
  return {
    ...doc,
    page: {
      ...{ ...doc.page, width, height, format },
      ...{ margin: sizes.margin ?? margin, safe: sizes.safe ?? safe },
    },
    grid: { ...doc.grid, gutter: sizes.gutter ?? gutter, baseline: sizes.baseline ?? baseline },
    guides,
    objects: doc.objects.map((object) => each(object)),
  };
}
