import { detach } from '../doc/detach.ts';
import { changePage, type Geometry, type PageSize, type Strategy, same } from '../doc/page.ts';
import type { Doc, DocObject, Given, Guides, Leaf, ObjectHome } from '../doc/types.ts';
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
  shown: Evaluated,
  { width, height, format }: PageSize & { format: string },
  strategy: Strategy,
): Doc {
  const from: PageSize = { width: doc.page.width, height: doc.page.height };
  const to: PageSize = { width, height };
  // Worked out for all at once, and only when something has to leave the layout.
  let loose: Map<string, Leaf> | undefined;
  const freed = (id: string) => {
    loose ??= new Map(
      leavesOf(detach(doc, new Set(shown.objects.keys()), shown).objects).map((o) => [o.id, o]),
    );
    return loose.get(id) as Leaf;
  };

  const each = (object: DocObject): DocObject => {
    if (object.kind === 'group') return { ...object, children: object.children.map(each) };
    const before = object.home;
    const seen = object.auto ? (shown.objects.get(object.id) ?? object) : object;
    const { now, home } = changePage(
      { now: geometryOf(seen), ...(before && { home: before }) },
      from,
      to,
      strategy,
      object.pins,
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
    objects: doc.objects.map(each),
  };
}
