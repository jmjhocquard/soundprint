import { contours } from 'd3-contour';
import { type Box, Dots, type InkIndex, Lines, perInk, Shapes } from '../geometry.ts';
import { type ArtInput, ease, type Family, reader } from '../types.ts';

/** The spectrogram, printed the ways pictures are printed. */
export const raster: Family = {
  id: 'raster',
  name: 'Raster',
  hint: 'The spectrogram as a print: level, pitch and time in dots, lines or cells.',
  forms: [
    {
      id: 'halftone',
      name: 'Halftone',
      hint: 'Dots that grow with level.',
      marks: ['mark.size', 'mark.across', 'mark.down', 'mark.density', 'mark.opacity'],
    },
    {
      id: 'engraving',
      name: 'Engraving',
      hint: 'Parallel lines that swell with level.',
      moves: 'levels',
      marks: ['mark.down', 'mark.density', 'mark.opacity'],
    },
    {
      id: 'contour',
      name: 'Contour',
      hint: 'Lines of equal level, like a map.',
      moves: 'levels',
      marks: ['mark.weight', 'mark.opacity'],
    },
    {
      id: 'zebra',
      name: 'Zebra',
      hint: 'Alternate steps of level, filled solid.',
      moves: 'levels',
    },
    {
      id: 'switch',
      name: 'Switch',
      hint: 'Each cell is on or off.',
      marks: ['mark.size', 'mark.turn', 'mark.down', 'mark.density', 'mark.opacity'],
    },
  ],
  params: [
    {
      id: 'pitch',
      label: 'Density',
      min: 12,
      max: 220,
      step: 1,
      hint: 'Dots, lines or cells across the sheet.',
      vary: 0.12,
      forms: ['halftone', 'engraving', 'switch'],
    },
    {
      id: 'levels',
      label: 'Steps',
      min: 3,
      max: 24,
      step: 1,
      hint: 'Steps between quiet and loud.',
      forms: ['contour', 'zebra'],
    },
    {
      id: 'angle',
      label: 'Angle',
      min: -90,
      max: 90,
      step: 1,
      unit: '°',
      hint: 'Turns the screen, not the sound.',
      vary: 0.3,
      forms: ['halftone', 'engraving'],
    },
    {
      id: 'gain',
      label: 'Gain',
      min: 20,
      max: 180,
      step: 1,
      unit: '%',
      hint: 'Size of the marks, or how much switches on.',
      vary: 0.07,
      forms: ['halftone', 'engraving', 'switch'],
      live: true,
    },
    {
      id: 'strips',
      label: 'Strips',
      min: 1,
      max: 8,
      step: 1,
      hint: 'Breaks time into rows, like lines of text.',
      vary: 0.2,
    },
    {
      id: 'soften',
      label: 'Smoothing',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Blurs fine detail.',
      vary: 0.25,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 0.3,
      max: 8,
      step: 0.1,
      hint: 'Line weight.',
      vary: 0.05,
      forms: ['contour'],
      live: ['contour'],
    },
    {
      id: 'way',
      label: 'Time runs',
      min: 0,
      max: 2,
      step: 1,
      names: ['Across', 'Up', 'Round'],
      absent: 0,
      hint: 'Across the sheet, up the sheet, or round a disc.',
      forms: ['halftone', 'engraving'],
    },
  ],
  draw(input) {
    const { form } = input;
    if (form === 'contour' || form === 'zebra') return drawContours(input);
    if (form === 'switch') return drawSwitch(input);
    return drawScreen(input);
  },
};

/** Rows of time down the sheet, and where each one sits. */
function layStrips(box: Box, count: number, unit: number) {
  const gap = count > 1 ? Math.min(box.height * 0.035, 16 * unit) : 0;
  const height = (box.height - gap * (count - 1)) / count;
  return {
    height,
    tops: Array.from({ length: count }, (_, i) => box.y + i * (height + gap)),
    find(x: number, y: number): { u: number; v: number } | null {
      const index = Math.floor((y - box.y) / (height + gap));
      const inside = (y - box.y - index * (height + gap)) / height;
      if (index < 0 || index >= count || inside < 0 || inside > 1) return null;
      return { u: (index + (x - box.x) / box.width) / count, v: 1 - inside };
    },
  };
}

/**
 * The same rows, laid another way: up the sheet with pitch across it, or round
 * a disc, one turn for each row with its lows towards the middle.
 */
function layWay(way: number, box: Box, count: number, unit: number) {
  if (way === 1) {
    const turned = { x: 0, y: 0, width: box.height, height: box.width };
    const strips = layStrips(turned, count, unit);
    return (x: number, y: number) =>
      y < box.y || y > box.y + box.height
        ? null
        : strips.find(box.y + box.height - y, box.x + box.width - x);
  }
  if (way === 2) {
    const [mx, my] = [box.x + box.width / 2, box.y + box.height / 2];
    const most = Math.min(box.width, box.height) / 2;
    const ring = { x: 0, y: 0, width: 1, height: most * (1 - HOLE) };
    const strips = layStrips(ring, count, unit);
    return (x: number, y: number) => {
      const turn = Math.atan2(x - mx, my - y) / (Math.PI * 2);
      return strips.find(turn < 0 ? turn + 1 : turn, most - Math.hypot(x - mx, y - my));
    };
  }
  return layStrips(box, count, unit).find;
}
/** Bare middle of a disc, as a share of its radius. */
const HOLE = 0.14;

function drawScreen({
  passage,
  box,
  form,
  params,
  inks,
  ink: inkOf,
  dial,
  reading,
  unit,
}: ArtInput) {
  const get = reader(params);
  const find = layWay(params.way ?? 0, box, Math.round(get('strips')), unit);
  const soften = get('soften') / 100;
  const grid = passage.grid(720, 96, reading, 0.0008 + soften * 0.012, 0.004 + soften * 0.05);
  const step = box.width / get('pitch');
  const gain = (time: number) => dial('gain', time) / 100;
  const dots = perInk(() => new Dots());
  const shapes = perInk(() => new Shapes());

  // In pitch mode each register is its own screen at its own angle, as in colour printing.
  // Not on a gradient: its neighbouring colours would only look like one muddy screen.
  const screens: { ink: InkIndex | null; turn: number; share: (v: number) => number }[] =
    inks.by === 'pitch' && inks.steps > 1 && !inks.ramp
      ? [
          {
            ink: inkOf({ time: 0, pitch: 5 / 6, level: 0 }),
            turn: 30,
            share: (v) => ramp((v - 0.52) / 0.16),
          },
          {
            ink: inkOf({ time: 0, pitch: 1 / 2, level: 0 }),
            turn: 60,
            share: (v) => ramp((v - 0.22) / 0.16) * ramp((0.8 - v) / 0.16),
          },
          {
            ink: inkOf({ time: 0, pitch: 1 / 6, level: 0 }),
            turn: 0,
            share: (v) => ramp((0.5 - v) / 0.16),
          },
        ]
      : [{ ink: null, turn: 0, share: () => 1 }];

  const mx = box.x + box.width / 2;
  const my = box.y + box.height / 2;
  const reach = Math.hypot(box.width, box.height) / 2 + step;
  for (const { ink, turn, share } of screens) {
    const angle = ((get('angle') + turn) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const count = Math.ceil(reach / step);
    for (let row = -count; row <= count; row++) {
      const across = row * step;
      if (form === 'halftone') {
        for (let col = -count; col <= count; col++) {
          // Every other row shifts half a step, so dots nest instead of lining up.
          const along = (col + (row & 1 ? 0.5 : 0)) * step;
          const x = mx + along * cos - across * sin;
          const y = my + along * sin + across * cos;
          if (x < box.x || x > box.x + box.width) continue;
          const place = find(x, y);
          if (!place) continue;
          const level = grid.at(place.u, place.v);
          const radius = step * 0.62 * gain(place.u) * Math.sqrt(level * share(place.v));
          if (radius < 0.45 * unit) continue;
          const mark = { time: place.u, pitch: place.v, level };
          dots.of(ink ?? inkOf(mark)).add(place.u, x, y, radius);
        }
        continue;
      }
      let xy: number[] = [];
      let widths: number[] = [];
      let time = 0;
      let current: InkIndex = 0;
      const flush = () => {
        if (xy.length >= 4) shapes.of(current).ribbon(time, xy, widths);
        xy = [];
        widths = [];
      };
      const fine = Math.min(step * 0.7, box.width / 260);
      for (let along = -reach; along <= reach; along += fine) {
        const x = mx + along * cos - across * sin;
        const y = my + along * sin + across * cos;
        const place = x >= box.x && x <= box.x + box.width ? find(x, y) : null;
        const level = place ? grid.at(place.u, place.v) * share(place.v) : 0;
        const width = place ? step * 0.98 * gain(place.u) * level : 0;
        if (!place || width < 0.35 * unit) {
          flush();
          continue;
        }
        const next = ink ?? inkOf({ time: place.u, pitch: place.v, level });
        const [lastX, lastY] = [xy.at(-2), xy.at(-1)];
        if (xy.length > 48 || next !== current) {
          flush();
          current = next;
          if (lastX !== undefined && lastY !== undefined) {
            xy.push(lastX, lastY);
            widths.push(width);
          }
        }
        if (xy.length <= 2) time = place.u;
        xy.push(x, y);
        widths.push(Math.min(width, step * 1.02));
      }
      flush();
    }
  }
  return form === 'halftone' ? dots.layers() : shapes.layers();
}

/** Ground falls to the sea before the edge of the map, so its lines close instead of being cut. */
const shore = (x: number, y: number) =>
  ease(Math.min(x, 1 - x) / 0.08) * ease(Math.min(y, 1 - y) / 0.12);

function drawContours({ passage, box, form, params, inks, dial, reading, unit }: ArtInput) {
  const get = reader(params);
  const count = Math.round(get('strips'));
  const strips = layStrips(box, count, unit);
  const soften = get('soften') / 100;
  const columns = 260;
  const rows = 88;
  const steps = Math.round(get('levels'));
  const grid = passage.grid(
    columns * count,
    rows,
    reading,
    (0.002 + soften * 0.02) / count,
    0.008 + soften * 0.06,
  );
  const lines = perInk(() => new Lines());
  const zebra = perInk(() => new Shapes());
  const thresholds = Array.from({ length: steps }, (_, i) => 0.06 + (0.9 * (i + 0.5)) / steps);

  strips.tops.forEach((top, strip) => {
    const part: number[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        // Row 0 is the lowest band, so flip it to the bottom of the strip.
        const value = grid.values[(rows - 1 - r) * columns * count + strip * columns + c] as number;
        part.push(form === 'contour' ? value * shore(c / (columns - 1), r / (rows - 1)) : value);
      }
    }
    /** Distance to the next contour, from how steep the ground is. */
    const spacingAt = (x: number, y: number) => {
      const c = Math.max(1, Math.min(columns - 2, Math.floor(x)));
      const r = Math.max(1, Math.min(rows - 2, Math.floor(y)));
      const value = (row: number, column: number) => part[row * columns + column] as number;
      const across = ((value(r, c + 1) - value(r, c - 1)) / 2) * (columns / box.width);
      const down = ((value(r + 1, c) - value(r - 1, c)) / 2) * (rows / strips.height);
      return 0.9 / steps / (Math.hypot(across, down) || 1e-9);
    };
    const px = (x: number) => box.x + (x / columns) * box.width;
    const py = (y: number) => top + (y / rows) * strips.height;
    contours()
      .size([columns, rows])
      .thresholds(thresholds)(part)
      .forEach((contour, step) => {
        const level = thresholds[step] as number;
        const ink = inks.only('level', { time: 0, pitch: 0, level });
        for (const ring of contour.coordinates.flat()) {
          if (ring.length < 8) continue;
          if (form === 'zebra') {
            const inkOfStep = inks.ramp ? ink : inks.turn(Math.floor(step / 2));
            const outline: number[] = [];
            for (const [x, y] of ring as [number, number][]) outline.push(px(x), py(y));
            zebra.of(inkOfStep).add((strip + 0.5) / count, outline);
            continue;
          }
          // Every fourth line is heavier, as on a survey map.
          const emphasis = step % 4 === 0 ? 1.9 : 0.8;
          const crowded = get('weight') * unit * 2.6;
          const onEdge = ([x, y]: number[]) =>
            (x as number) <= 0.01 ||
            (y as number) <= 0.01 ||
            (x as number) >= columns - 0.01 ||
            (y as number) >= rows - 0.01;
          let open = false;
          let block = -1;
          for (const point of ring) {
            const [x, y] = point as [number, number];
            // On cliffs only the heavy lines run through, as cartographers do it.
            if (onEdge(point) || (step % 4 !== 0 && spacingAt(x, y) < crowded)) {
              open = false;
              continue;
            }
            const next = Math.floor(x / 12);
            if (!open || next !== block) {
              if (open) lines.of(ink).to(px(x), py(y));
              const time = (strip + x / columns) / count;
              lines.of(ink).begin(dial('weight', time) * unit * emphasis, time);
              open = true;
              block = next;
            }
            lines.of(ink).to(px(x), py(y));
          }
        }
      });
  });
  if (form === 'zebra') return zebra.layers({ smooth: true, compound: true });
  return lines.layers({ smooth: true });
}

function drawSwitch({ passage, box, params, ink: inkOf, dial, reading, unit }: ArtInput) {
  const get = reader(params);
  const count = Math.round(get('strips'));
  const strips = layStrips(box, count, unit);
  const across = Math.round(get('pitch'));
  const cell = box.width / across;
  const rows = Math.max(4, Math.round(strips.height / (cell * 1.6)));
  const soften = get('soften') / 100;
  const grid = passage.grid(across * count, rows, reading, (soften * 0.02) / count, soften * 0.05);
  const shapes = perInk(() => new Shapes());
  const height = strips.height / rows;
  strips.tops.forEach((top, strip) => {
    for (let r = 0; r < rows; r++) {
      const y = top + strips.height - (r + 1) * height;
      let from = 0;
      let current: InkIndex | null = null;
      const close = (to: number) => {
        if (current === null) return;
        // Hairline between rows keeps the cells legible as cells.
        shapes
          .of(current)
          .rect(
            (strip * across + from) / (across * count),
            box.x + from * cell,
            y + height * 0.06,
            (to - from) * cell,
            height * 0.88,
          );
      };
      for (let c = 0; c < across; c++) {
        const level = grid.values[r * across * count + strip * across + c] as number;
        const t = (strip * across + c) / (across * count);
        const threshold = 0.82 - (dial('gain', t) / 180) * 0.72;
        const on = level > threshold;
        const next = on
          ? inkOf({
              time: t,
              pitch: (r + 0.5) / rows,
              level: (level - threshold) / (1 - threshold),
            })
          : null;
        if (next !== current) {
          close(c);
          from = c;
          current = next;
        }
      }
      close(across);
    }
  });
  return shapes.layers();
}

const ramp = (value: number) => Math.min(1, Math.max(0, value));
