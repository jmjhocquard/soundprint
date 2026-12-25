import type { LayoutSpec } from './layouts.ts';

/**
 * The layouts that came with 2.0. Each is a relation between the title, the
 * artwork and the small lines, not a set of positions, so it holds on a sleeve,
 * a poster and a banner. Where a sheet lies on its side, most of them turn too.
 */
export const MODERN: readonly LayoutSpec[] = [
  {
    id: 'centred',
    name: 'Centred',
    hint: 'Everything on one axis: art, title, small lines.',
    arrange(desk) {
      const { width, height, margin, wide, short, size, cap, step } = desk;
      const room = width - margin * 2;
      const lines = desk.clusterLines(room);
      const foot = height - margin - Math.max(0, lines - 1) * step;
      const title = desk.fit(
        { width: room * 0.86, height: height * (wide ? 0.2 : 0.15), lines: 2 },
        { align: 'centre' },
      );
      const words = lines ? foot - cap - size * 1.5 : height - margin;
      const top = title ? words - title.height - title.depth : words;
      const artHeight = top - margin * 1.6 - (title || lines ? short * 0.045 : -margin * 0.4);
      const artWidth = Math.min(width - margin * 3.2, artHeight * (wide ? 1.7 : 1.25));
      desk.art({ x: (width - artWidth) / 2, y: margin * 1.6, width: artWidth, height: artHeight });
      if (title) {
        desk.title(title, (width - title.width) / 2, top, { style: { align: 'centre' } });
      }
      desk.cluster(margin, foot, room);
    },
  },
  {
    id: 'loud',
    name: 'Loud',
    hint: 'The title takes most of the sheet, the art what is left above it.',
    arrange(desk) {
      const { width, height, margin, wide, short, size, cap } = desk;
      const room = width - margin * 2;
      const title = desk.fit({ width: room, height: height * (wide ? 0.56 : 0.6), lines: 6 });
      const top = height - margin - (title ? title.height + title.depth : 0);
      const captions = desk.captions.length > 0;
      const line = title ? top - short * 0.035 : height - margin;
      const under = captions ? line - cap - size * 0.9 : title ? line : height;
      desk.art({ x: 0, y: 0, width, height: under });
      desk.row(margin, line, room);
      if (title) desk.title(title, margin, top);
    },
  },
  {
    id: 'band',
    name: 'Band',
    hint: 'A solid band across art that covers the sheet.',
    needs: ['frame', 'panel'],
    arrange(desk) {
      const { width, height, margin, wide, short, size, cap } = desk;
      desk.art({ x: 0, y: 0, width, height });
      const room = width - margin * 2;
      const title = desk.fit({ width: room, height: height * (wide ? 0.2 : 0.13), lines: 2 });
      const captions = desk.captions.length > 0;
      if (!title && !captions) return;
      const pad = short * 0.035;
      const heading = title ? title.height + title.depth : 0;
      const foot = captions ? cap + (title ? size * 1.5 : 0) : 0;
      const tall = pad * 2 + heading + foot;
      // Two thirds down, where a sheet carries weight without falling over.
      const y = Math.min(height - margin - tall, height * 0.66 - tall / 2);
      desk.solid({ x: 0, y, width, height: tall });
      if (title) desk.title(title, margin, y + pad, { fill: 'paper' });
      desk.row(margin, y + tall - pad, room, { fill: 'paper' });
    },
  },
  {
    id: 'mat',
    name: 'Mat',
    hint: 'A framed print: wide paper around the art, small lines in the corners.',
    arrange(desk) {
      const { width, height, margin, short, size, cap } = desk;
      const mat = Math.max(short * 0.17, margin + size * 3);
      const title = desk.fit(
        { width: width - mat * 2, height: mat * 0.36, lines: 1 },
        { align: 'centre' },
      );
      // Lower than it is high, or the art would seem to slide down.
      const foot = mat * 1.3;
      desk.art({ x: mat, y: mat, width: width - mat * 2, height: height - mat - foot });
      if (title) {
        desk.title(
          title,
          (width - title.width) / 2,
          height - foot + (foot - margin - cap - size - title.height) / 2,
          { style: { align: 'centre' } },
        );
      }
      const half = (width - margin * 3) / 2;
      const right = margin * 2 + half;
      const [a, b, c, d] = desk.captions;
      if (a) desk.put(desk.single(a, half), margin, margin + cap);
      if (b) desk.put(desk.single(b, half), right, margin + cap, { align: 'end' });
      if (c) desk.put(desk.single(c, half), margin, height - margin);
      if (d) desk.put(desk.single(d, half), right, height - margin, { align: 'end' });
    },
  },
  {
    id: 'split',
    name: 'Split',
    hint: 'Half art, half solid ink with the words in it.',
    needs: ['frame', 'panel'],
    arrange(desk) {
      const { width, height, margin, wide, cap } = desk;
      const x = wide ? width / 2 : 0;
      const y = wide ? 0 : height / 2;
      const room = width - x - margin * 2;
      const tall = height - y - margin * 2;
      desk.art({ x: 0, y: 0, width: wide ? x : width, height: wide ? height : y });
      desk.solid({ x, y, width: width - x, height: height - y });
      const items = desk.within(desk.captions, room, tall * 0.42);
      const words = desk.stackHeight(items, room);
      const title = desk.fit({
        width: room,
        height: Math.min(tall * 0.62, tall - words - (words ? cap * 3 : 0)),
        lines: 4,
      });
      if (title) desk.title(title, x + margin, y + margin, { fill: 'paper' });
      desk.stack(items, x + margin, height - margin, room, { fill: 'paper', from: 'bottom' });
    },
  },
  {
    id: 'modules',
    name: 'Modules',
    hint: 'Set on a grid of modules: small lines down one column, art over the others.',
    arrange(desk) {
      const { width, height, margin, wide, cap } = desk;
      const [columns, rows] = wide ? [6, 4] : [4, 6];
      const gutter = margin * 0.5;
      const cellWidth = (width - margin * 2 - gutter * (columns - 1)) / columns;
      const cellHeight = (height - margin * 2 - gutter * (rows - 1)) / rows;
      const across = (n: number) => margin + n * (cellWidth + gutter);
      const down = (n: number) => margin + n * (cellHeight + gutter);
      const wideOf = (n: number) => n * cellWidth + (n - 1) * gutter;
      const highOf = (n: number) => n * cellHeight + (n - 1) * gutter;
      const items = desk.captions;
      if (wide) {
        desk.art({ x: across(2), y: down(0), width: wideOf(4), height: highOf(4) });
        const title = desk.fit({ width: wideOf(2), height: highOf(2), lines: 4 });
        if (title) desk.title(title, across(0), down(0));
        const half = Math.ceil(items.length / 2);
        const parts = [items.slice(0, half), items.slice(half)];
        parts.forEach((part, i) => {
          const held = desk.within(part, cellWidth, highOf(2) - cap);
          desk.stack(held, across(i), down(2) + cap, cellWidth);
        });
        return;
      }
      desk.art({ x: across(1), y: down(1), width: wideOf(3), height: highOf(4) });
      const title = desk.fit({ width: wideOf(4), height: highOf(1), lines: 2 });
      if (title) desk.title(title, across(0), down(0));
      // Names at the head of the column, figures at the foot of the sheet.
      const names = desk.within(desk.credits, cellWidth, highOf(4));
      desk.stack(names, across(0), down(1) + cap, cellWidth);
      desk.facts.slice(0, 4).forEach((item, i) => {
        desk.put(desk.wrap(item, cellWidth), across(i), down(5) + cap);
      });
    },
  },
  {
    id: 'open',
    name: 'Open space',
    hint: 'Small art and small words, far apart. Most of the sheet stays empty.',
    arrange(desk) {
      const { width, height, margin, wide, cap } = desk;
      const artWidth = width * (wide ? 0.34 : 0.52);
      const artHeight = Math.min(height * (wide ? 0.62 : 0.4), artWidth * 1.25);
      desk.art({
        x: width - margin - artWidth,
        y: height - margin - artHeight,
        width: artWidth,
        height: artHeight,
      });
      const title = desk.fit({ width: width * 0.46, height: height * 0.085, lines: 2 });
      if (title) desk.title(title, margin, margin);
      const room = width - artWidth - margin * 3;
      const items = desk.within(desk.captions, room, artHeight - cap);
      desk.stack(items, margin, height - margin, room, { from: 'bottom' });
    },
  },
  {
    id: 'flush',
    name: 'Flush right',
    hint: 'Words along the right edge, art running off the left.',
    arrange(desk) {
      const { width, height, margin, wide, short, cap } = desk;
      const align = 'end';
      if (wide) {
        const artWidth = width * 0.58;
        const x = artWidth + margin;
        const room = width - x - margin;
        desk.art({ x: 0, y: 0, width: artWidth, height });
        const title = desk.fit({ width: room, height: height * 0.46, lines: 4 }, { align });
        if (title) {
          desk.title(title, width - margin - title.width, margin, { style: { align } });
        }
        const items = desk.within(desk.captions, room, height * 0.38);
        desk.stack(items, x, height - margin, room, { from: 'bottom', align });
        return;
      }
      const title = desk.fit(
        { width: width - margin * 2, height: height * 0.24, lines: 3 },
        { align },
      );
      const top = height - margin - (title ? title.height + title.depth : 0);
      const artWidth = width * 0.7;
      const artHeight = top - (title ? short * 0.05 : 0);
      const x = artWidth + margin * 0.7;
      const room = width - x - margin;
      desk.art({ x: 0, y: 0, width: artWidth, height: artHeight });
      const items = desk.within(desk.captions, room, artHeight - margin - cap);
      desk.stack(items, x, margin + cap, room, { align });
      if (title) desk.title(title, width - margin - title.width, top, { style: { align } });
    },
  },
  {
    id: 'columns',
    name: 'Columns',
    hint: 'A page of a magazine: headline, three columns of small lines, picture.',
    arrange(desk) {
      const { width, height, margin, wide, short, cap, step } = desk;
      const room = width - margin * 2;
      const title = desk.fit({ width: room, height: height * (wide ? 0.26 : 0.2), lines: 2 });
      const gap = margin * 0.6;
      const column = (room - gap * 2) / 3;
      const { credits, facts } = desk;
      const half = Math.ceil(facts.length / 2);
      const parts = credits.length
        ? [credits, facts.slice(0, half), facts.slice(half)]
        : [facts.slice(0, 2), facts.slice(2, 4), facts.slice(4)];
      const held = parts.map((part) => desk.within(part, column, cap + step * 3));
      const under = margin + (title ? title.height + title.depth + short * 0.035 : 0);
      const tall = Math.max(0, ...held.map((part) => desk.stackHeight(part, column)));
      if (title) desk.title(title, margin, margin);
      held.forEach((part, i) => {
        desk.stack(part, margin + i * (column + gap), under + cap, column);
      });
      const top = under + tall + (tall ? short * 0.045 : 0);
      desk.art({ x: margin, y: top, width: room, height: height - margin - top });
    },
  },
  {
    id: 'overhang',
    name: 'Overhang',
    hint: 'Art pushed into one corner, the title low on the other side.',
    arrange(desk) {
      const { width, height, margin, wide, short, cap } = desk;
      const x = width * (wide ? 0.4 : 0.3);
      const room = x - margin * 1.6;
      const title = desk.fit({
        width: wide ? x - margin * 2 : width - margin * 2,
        height: height * (wide ? 0.5 : 0.26),
        lines: wide ? 5 : 3,
      });
      const top = height - margin - (title ? title.height + title.depth : 0);
      const bottom = wide ? height * 0.86 : top - (title ? short * 0.06 : 0);
      desk.art({ x, y: 0, width: width - x, height: bottom });
      if (wide) {
        const items = desk.within(desk.captions, room, top - margin * 2 - cap);
        desk.stack(items, margin, margin + cap, room);
      } else {
        const items = desk.within(desk.captions, room, bottom - margin);
        desk.stack(items, margin, bottom, room, { from: 'bottom' });
      }
      if (title) desk.title(title, margin, top);
    },
  },
  {
    id: 'strip',
    name: 'Strip',
    hint: 'The art as one long strip from edge to edge, words above and below.',
    arrange(desk) {
      const { width, height, margin, wide, short, cap } = desk;
      const top = height * (wide ? 0.42 : 0.4);
      const tall = height * (wide ? 0.3 : 0.24);
      const between = short * 0.045;
      desk.art({ x: 0, y: top, width, height: tall });
      const title = desk.fit({
        width: width - margin * 2,
        height: Math.min(top - margin - between, height * 0.3),
        lines: 3,
      });
      if (title) desk.title(title, margin, top - between - title.height - title.depth);
      const room = Math.min(width - margin * 2, Math.max(short * 0.46, desk.size * 24));
      const y = top + tall + between;
      const items = desk.within(desk.captions, room, height - margin - y);
      desk.stack(items, margin, y + cap, room);
    },
  },
  {
    id: 'round',
    name: 'Round',
    hint: 'The title on a ring around the art, as on the label of a record.',
    arrange(desk) {
      const { width, height, margin, wide, short, step, cap } = desk;
      const lines = wide ? 0 : desk.clusterLines(width - margin * 2);
      const foot = lines ? cap + (lines - 1) * step + margin * 0.7 : 0;
      const side = Math.min(width, height - foot) - margin * 2;
      const letters = short * 0.085;
      const radius = side / 2 - letters;
      const x = wide ? width - margin - side / 2 : width / 2;
      const y = (height - foot) / 2;
      // Its corners stay inside the ring.
      const art = radius * 2 * 0.67;
      desk.art({ x: x - art / 2, y: y - art / 2, width: art, height: art });
      desk.ring(x, y, radius, letters);
      if (wide) {
        const room = width - side - margin * 3;
        const items = desk.within(desk.captions, room, height * 0.6);
        desk.stack(items, margin, height - margin, room, { from: 'bottom' });
      } else desk.cluster(margin, height - margin - (lines - 1) * step, width - margin * 2);
    },
  },
  {
    id: 'column',
    name: 'Tall column',
    hint: 'The art as a column from top to bottom, title and measurements beside it.',
    arrange(desk) {
      const { width, height, margin, wide } = desk;
      const artWidth = width * (wide ? 0.3 : 0.42);
      const x = artWidth + margin;
      const room = width - x - margin;
      desk.art({ x: 0, y: 0, width: artWidth, height });
      const table = desk.tableHeight(room);
      const title = desk.fit({
        width: room,
        height: Math.min(height * 0.55, height - margin * 3 - table),
        lines: 5,
      });
      if (title) desk.title(title, x, margin);
      desk.table(x, height - margin, room, 'bottom');
    },
  },
  {
    id: 'caption',
    name: 'Wall label',
    hint: 'Large art, and words no bigger than a label beside a painting.',
    arrange(desk) {
      const { width, height, margin, short, size, cap } = desk;
      const room = Math.min(width - margin * 2, Math.max(short * 0.5, size * 26));
      const title = desk.fit({ width: room, height: size * 2.1, lines: 1 });
      const items = desk.within(desk.captions, room, desk.cap + desk.step * 2);
      const words = desk.stackHeight(items, room);
      const heading = title ? title.height + title.depth + (words ? cap * 1.2 : 0) : 0;
      const top = height - margin - words - heading;
      desk.art({
        x: margin,
        y: margin,
        width: width - margin * 2,
        height: top - margin - (heading + words ? short * 0.04 : 0),
      });
      if (title) desk.title(title, margin, top);
      desk.stack(items, margin, height - margin, room, { from: 'bottom' });
    },
  },
  {
    id: 'obi',
    name: 'Obi',
    hint: 'A solid paper strip down one side, as around a Japanese pressing.',
    needs: ['frame', 'panel'],
    arrange(desk) {
      const { width, height, margin, wide, cap, step } = desk;
      const strip = width * (wide ? 0.17 : 0.24);
      desk.art({ x: strip, y: 0, width: width - strip, height });
      desk.solid({ x: 0, y: 0, width: strip, height });
      const inset = margin * 0.8;
      const items = desk.captions.slice(0, 4);
      const block = Math.min(desk.longest(items), height * 0.28);
      const from = height - inset - (items.length ? block + margin : 0);
      const title = desk.fit({ width: from - inset, height: strip - inset * 1.8, lines: 2 });
      items.forEach((item, i) => {
        desk.put(desk.single(item, block), height - inset, inset + cap + i * step, {
          up: true,
          fill: 'paper',
        });
      });
      if (title) desk.title(title, inset, from, { up: true, fill: 'paper' });
    },
  },
];
