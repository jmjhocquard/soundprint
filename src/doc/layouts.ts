import { type Arranged, Desk, type SetText } from './arrange.ts';
import { MODERN } from './compositions.ts';
import type { Doc, DocObject, Role } from './types.ts';

export interface LayoutSpec {
  id: string;
  name: string;
  hint: string;
  /** Objects it cannot do without. */
  needs?: readonly Role[];
  arrange(desk: Desk): void;
}

/** How far a title has to be lifted whose tails would hang over the edge of a low sheet. */
const outOf = ({ careful, margin }: Desk, { depth }: { depth: number }) =>
  careful && depth > margin ? depth - margin * 0.9 : 0;

/** The seven layouts of 1.x. Their proportions are pinned by `tests/fixtures/sheets-1.1.jsonl`. */
const CLASSIC: readonly LayoutSpec[] = [
  {
    id: 'plate',
    name: 'Plate',
    hint: 'Art inside margins, title at the foot.',
    arrange(desk) {
      const { width, height, margin, wide, short, size, cap } = desk;
      if (wide) {
        const { artWidth, x, room, title } = desk.roomy(
          [0.62, 0.55, 0.48].map((share) => () => {
            const artWidth = width * share;
            const x = margin * 2 + artWidth;
            const room = width - x - margin;
            const title = desk.fit({ width: room, height: height * 0.42, lines: 4 });
            return { artWidth, x, room, title };
          }),
        );
        desk.art({ x: margin, y: margin, width: artWidth, height: height - margin * 2 });
        desk.stack(desk.captions, x, margin + cap, room);
        if (title) desk.title(title, x, height - margin - title.height - outOf(desk, title));
        return;
      }
      const title = desk.fit({ width: width - margin * 2, height: height * 0.17, lines: 2 });
      const captions = desk.captions.length > 0;
      const titleTop = title
        ? height - margin - title.height - Math.max(0, title.depth - margin * 0.45)
        : height - margin;
      const line = titleTop - (title ? short * 0.036 : 0);
      const lift = desk.rowLift(width - margin * 2);
      const foot = captions ? line - lift - size * 1.7 : titleTop - (title ? short * 0.04 : 0);
      desk.art({ x: margin, y: margin, width: width - margin * 2, height: foot - margin });
      desk.row(margin, line, width - margin * 2);
      if (title) desk.title(title, margin, titleTop);
    },
  },
  {
    id: 'masthead',
    name: 'Masthead',
    hint: 'Title across the top, art running off the sheet.',
    arrange(desk) {
      const { width, height, margin, wide, short, size, cap } = desk;
      if (wide) {
        const items = desk.captions.slice(0, 6);
        // The captions take the corner at the end of the title's line.
        const column = items.length > 0 ? Math.min(desk.longest(items), width * 0.2) : 0;
        const room = width - margin * 2 - (column ? column + margin * 1.5 : 0);
        const title = desk.fit({ width: room, height: height * 0.2, lines: 2 });
        const block = desk.stackHeight(items, column);
        const top =
          margin + Math.max(title ? title.height + title.depth : 0, block) + short * 0.045;
        desk.art({ x: 0, y: top, width, height: height - top });
        if (title) desk.title(title, margin, margin);
        desk.stack(items, width - margin - column, margin + cap, column);
        return;
      }
      const title = desk.fit({ width: width - margin * 2, height: height * 0.22, lines: 3 });
      const captions = desk.captions.length > 0;
      const under = title ? margin + title.height + title.depth : margin * 0.6;
      const line = under + short * 0.03 + cap + desk.rowLift(width - margin * 2);
      const top = captions ? line + size * 1.4 : under + short * 0.03;
      desk.art({ x: 0, y: top, width, height: height - top });
      if (title) desk.title(title, margin, margin);
      desk.row(margin, line, width - margin * 2);
    },
  },
  {
    id: 'spine',
    name: 'Spine',
    hint: 'Title up the left edge.',
    arrange(desk) {
      const { width, height, margin, wide } = desk;
      const rail = width * (wide ? 0.14 : 0.2);
      const items = desk.captions.slice(0, 5);
      // Captions sit at the foot of the rail and read the same way as the title.
      const block = Math.min(desk.longest(items), height * 0.3);
      const inset = margin * 0.8;
      const from = height - inset - (items.length ? block + margin : 0);
      const title = desk.fit({ width: from - inset, height: rail - inset * 1.7, lines: 2 });
      desk.art({ x: rail, y: 0, width: width - rail, height });
      desk.upright(items, inset, height - inset, block);
      if (title) desk.title(title, inset, from, { up: true });
    },
  },
  {
    id: 'sleeve',
    name: 'Sleeve',
    hint: 'A square figure in open space.',
    arrange(desk) {
      const { width, height, margin, wide, tall, short, size, cap } = desk;
      const shares = wide ? [1, 0.88, 0.76] : [1];
      const { side, x, y, room, title } = desk.roomy(
        shares.map((share) => () => {
          const side = wide ? (height - margin * 2) * share : short * (tall ? 0.78 : 0.66);
          const x = width - margin - side;
          const y = wide ? margin : Math.max(margin, (height - side) * (tall ? 0.3 : 0.26));
          const room = wide ? x - margin * 2 : width - margin * 2;
          const title = desk.fit({
            width: wide ? room : Math.min(room, width * 0.8),
            height: wide ? height * 0.4 : Math.min(height * 0.18, height - y - side - margin * 1.8),
            lines: wide ? 4 : 2,
          });
          return { side, x, y, room, title };
        }),
      );
      const beside = wide ? room : x - margin * 1.5;
      desk.art({ x, y, width: side, height: side });
      const across = width - margin * 2;
      if (!wide && beside < size * 12) {
        desk.row(margin, margin + cap + desk.rowLift(across), across);
      } else desk.stack(desk.captions, margin, (wide ? margin : y) + cap, beside);
      if (title) desk.title(title, margin, height - margin - title.height - outOf(desk, title));
    },
  },
  {
    id: 'label',
    name: 'Label',
    hint: 'Art over the whole sheet, title on a label.',
    needs: ['frame', 'panel'],
    arrange(desk) {
      const { width, height, margin, wide, short, cap } = desk;
      desk.art({ x: 0, y: 0, width, height });
      const pad = short * 0.032;
      const most = width * (wide ? 0.34 : 0.56);
      const room = most - pad * 2;
      const title = desk.fit({ width: room, height: height * (wide ? 0.2 : 0.11), lines: 3 });
      // Five lines at most, so a name on two of them costs a figure.
      const items = desk.captions.slice(0, 5);
      const set = items.map((item) => desk.wrap(item, room).block);
      const words = desk.stackHeight(items, room);
      if (!title && words === 0) return;
      const heading = title ? title.height + title.depth : 0;
      const between = title && words ? pad * 0.8 : 0;
      const labelHeight = pad * 2 + heading + between + words;
      const labelWidth = Math.min(
        most,
        pad * 2 + Math.max(title?.width ?? 0, ...set.map((block) => block.width)),
      );
      const y = height - margin - labelHeight;
      // Printed in reverse, so the label reads as an object and not as a hole in the artwork.
      desk.panel({ x: margin, y, width: labelWidth, height: labelHeight }, short * 0.011);
      if (title) desk.title(title, margin + pad, y + pad, { fill: 'paper' });
      desk.stack(items, margin + pad, y + pad + heading + between + cap, room, { fill: 'paper' });
    },
  },
  {
    id: 'index',
    name: 'Index',
    hint: 'Title beside a table of measurements.',
    arrange(desk) {
      const { width, height, margin, wide, short, cap } = desk;
      if (wide) {
        const artWidth = width * 0.64;
        const x = margin * 2 + artWidth;
        const room = width - x - margin;
        const title = desk.fit({ width: room, height: height * 0.5, lines: 5 });
        desk.art({ x: margin, y: margin, width: artWidth, height: height - margin * 2 });
        if (title) desk.title(title, x, margin);
        desk.table(x, height - margin, room, 'bottom');
        return;
      }
      const room = (width - margin * 3) / 3;
      const table = desk.tableHeight(room);
      const title = desk.fit({
        width: table ? room * 2 : width - margin * 2,
        height: height * 0.24,
        lines: 3,
      });
      // The words take the height they need and the artwork gets the rest.
      const top = height - margin - Math.max(title ? title.height + title.depth : 0, table);
      desk.art({
        x: margin,
        y: margin,
        width: width - margin * 2,
        height: top - margin - short * 0.045,
      });
      if (title) desk.title(title, margin, top);
      desk.table(margin * 2 + room * 2, top + cap, room, 'top');
    },
  },
  {
    id: 'bare',
    name: 'Bare',
    hint: 'Art only, over the whole sheet.',
    arrange(desk) {
      desk.art({ x: 0, y: 0, width: desk.width, height: desk.height });
    },
  },
];

export const LAYOUTS: readonly LayoutSpec[] = [...CLASSIC, ...MODERN];

/** Every layout once, by what leads in it. */
export const LAYOUT_GROUPS: readonly { name: string; says: string; layouts: readonly string[] }[] =
  [
    {
      name: 'Art first',
      says: 'The artwork is large, or runs off the sheet.',
      layouts: ['masthead', 'plate', 'label', 'band', 'spine', 'obi', 'overhang', 'bare'],
    },
    {
      name: 'Words first',
      says: 'The title or the small lines carry the sheet.',
      layouts: ['loud', 'split', 'columns', 'modules', 'index', 'column', 'flush', 'round'],
    },
    {
      name: 'Quiet',
      says: 'Much empty paper around everything.',
      layouts: ['sleeve', 'centred', 'mat', 'caption', 'strip', 'open'],
    },
  ];

export const layoutOf = (id: string): LayoutSpec | undefined =>
  LAYOUTS.find((layout) => layout.id === id);

/** Where the layout puts every object that follows it. */
export function arrange(
  doc: Doc,
  objects: readonly DocObject[],
  set: SetText,
  filled: (text: string) => string,
): Arranged {
  const layout = doc.layout && layoutOf(doc.layout.id);
  if (!layout) return new Map();
  const desk = new Desk(doc, objects, set, filled);
  layout.arrange(desk);
  return desk.patches;
}
