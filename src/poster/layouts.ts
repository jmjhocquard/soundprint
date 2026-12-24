import type { Envelope } from '../audio/analyse.ts';
import type { Figures } from './figures.ts';
import { CAP_HEIGHT, type Matrix, num, type PosterNode } from './model.ts';
import { BAR_ROWS, type Palette, type ShapeId } from './options.ts';
import { fitTitle, placeTitle } from './title.ts';
import type { Typesetter } from './typesetter.ts';

export interface LayoutInput {
  width: number;
  height: number;
  shape: ShapeId;
  title: string;
  palette: Palette;
  /** Linear full scale, one value per slice. */
  envelope: Envelope;
  filePeak: number;
  figures: Figures;
  type: Typesetter;
}

const upright = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
/** Turned a quarter clockwise, so the text reads down the sheet. */
const readingDown = (x: number, y: number): Matrix => [0, 1, -1, 0, x, y];

const smallSize = (width: number, height: number) => 0.0162 * Math.min(width, height * 1.25);

/**
 * Line. Time runs down the sheet (or along it, when wide) and the sound grows
 * from one hard spine until its loudest moments run off the edge.
 * Peak prints in ink. RMS prints in accent, inside it, at the same scale.
 */
export function lineLayout(input: LayoutInput): PosterNode[] {
  const { width, height, palette, envelope, filePeak, figures, type, title } = input;
  const wide = width > height;
  // `along` is the time axis, `across` is loudness.
  const along = wide ? width : height;
  const across = wide ? height : width;
  const spine = 0.3 * across;
  const gain = filePeak > 0 ? (0.74 * across) / filePeak : 0;

  const profile = (values: Float64Array): string => {
    const point = (time: number, level: number) =>
      wide ? `${num(time)} ${num(across - level)}` : `${num(level)} ${num(time)}`;
    let d = `M${point(0, spine)}`;
    values.forEach((value, i) => {
      const level = Math.min(across, spine + value * gain);
      d += `L${point((i * along) / values.length, level)}`;
      d += `L${point(((i + 1) * along) / values.length, level)}`;
    });
    return `${d}L${point(along, spine)}Z`;
  };

  const rule = 0.004 * across;
  const nodes: PosterNode[] = [
    wide
      ? {
          kind: 'rect',
          x: 0,
          y: across - spine,
          width: along,
          height: rule,
          fill: palette.secondary,
        }
      : {
          kind: 'rect',
          x: spine - rule,
          y: 0,
          width: rule,
          height: along,
          fill: palette.secondary,
        },
    { kind: 'path', d: profile(envelope.peak), fill: palette.ink },
    { kind: 'path', d: profile(envelope.rms), fill: palette.accent },
  ];

  const inset = 0.04 * across;
  const fitted = fitTitle(type, title, {
    width: along - 2 * inset,
    height: 0.165 * across,
    depth: 0.05 * across,
    maxLines: 3,
  });
  if (fitted) {
    // The top of the ink sits against the spine, whatever the size.
    const top = 0.275 * across;
    const origin = wide ? upright(inset, across - top) : readingDown(top, inset);
    nodes.push(...placeTitle(fitted, origin, palette.ink));
  }

  const baseline = 0.034 * across;
  const fields = [
    figures.name,
    figures.duration,
    figures.channels,
    figures.peak,
    figures.rms,
    figures.crest,
  ];
  nodes.push(
    ...spread(type, fields, along - 2 * inset, smallSize(width, height)).map(({ x, line }) =>
      line.place(
        wide ? upright(inset + x, across - baseline) : readingDown(baseline, inset + x),
        palette.ink,
      ),
    ),
  );
  return nodes;
}

/** Centre height and full reach of the disc, as shares of the poster width. */
const DISCS: Record<ShapeId, { y: number; r: number }> = {
  square: { y: 0.3, r: 0.44 },
  portrait: { y: 0.395, r: 0.5 },
  tall: { y: 0.55, r: 0.54 },
  wide: { y: 0.29, r: 0.37 },
};

/** The sweep leaves a gap towards the cropped edge, so every slice starts on the sheet. */
const DISC_START = (42 * Math.PI) / 180;
const DISC_SWEEP = (276 * Math.PI) / 180;

/**
 * Disc. Time runs clockwise round an oversized disc that hangs off the sheet.
 * Peak grows outward in ink. RMS cuts inward in accent, at its own scale.
 */
export function discLayout(input: LayoutInput): PosterNode[] {
  const { width, height, shape, palette, envelope, filePeak, figures, type, title } = input;
  const disc = DISCS[shape];
  const reach = disc.r * width;
  const base = 0.66 * reach;
  // The rim meets the sheet edge exactly where the sweep starts and ends.
  const cx = width - base * Math.cos(DISC_START);
  const cy = disc.y * width;
  const loudestRms = envelope.rms.reduce((a, b) => Math.max(a, b), 0);

  const at = (radius: number, angle: number) =>
    `${num(cx + radius * Math.cos(angle))} ${num(cy + radius * Math.sin(angle))}`;
  const ring = (values: Float64Array, radiusFor: (value: number) => number, edge: number) => {
    const angle = (i: number) => DISC_START + (i / values.length) * DISC_SWEEP;
    let d = `M${at(edge, angle(0))}`;
    values.forEach((value, i) => {
      const radius = radiusFor(value);
      d += `L${at(radius, angle(i))}A${num(radius)} ${num(radius)} 0 0 1 ${at(radius, angle(i + 1))}`;
    });
    return `${d}L${at(edge, angle(values.length))}A${num(edge)} ${num(edge)} 0 1 0 ${at(edge, angle(0))}Z`;
  };

  const circle = (radius: number) =>
    `M${at(radius, 0)}A${num(radius)} ${num(radius)} 0 1 1 ${at(radius, Math.PI)}A${num(radius)} ${num(radius)} 0 1 1 ${at(radius, 0)}Z`;

  const nodes: PosterNode[] = [];
  if (filePeak > 0) {
    nodes.push(
      { kind: 'path', d: circle(base), fill: palette.ink },
      {
        kind: 'path',
        // Starts just inside the disc so no hairline shows between the two shapes.
        d: ring(envelope.peak, (v) => base + (v / filePeak) * 0.34 * reach, base * 0.98),
        fill: palette.ink,
      },
      {
        kind: 'path',
        d: ring(envelope.rms, (v) => base - (v / loudestRms) * 0.4 * reach, base),
        fill: palette.accent,
      },
    );
  } else {
    // Silence is a bare disc with an unbroken rim.
    nodes.push(
      { kind: 'path', d: circle(base), fill: palette.ink },
      { kind: 'path', d: circle(base - 0.012 * width), fill: palette.accent },
      { kind: 'path', d: circle(base - 0.016 * width), fill: palette.ink },
    );
  }

  const margin = 0.04 * width;
  const wide = shape === 'wide';
  const fitted = fitTitle(type, title, {
    width: wide ? 0.42 * width : width - 2 * margin,
    height: wide ? 0.5 * height : 0.19 * height,
    depth: 0.055 * height,
    maxLines: wide ? 4 : 3,
  });
  if (fitted) {
    const last = (wide ? 0.9 : 0.94) * height;
    nodes.push(...placeTitle(fitted, upright(margin, last - fitted.height), palette.ink));
  }

  const size = smallSize(width, height);
  const fields = [
    figures.name,
    figures.duration,
    figures.channels,
    figures.peak,
    figures.rms,
    figures.crest,
  ];
  fields.forEach((text, i) => {
    const line = type.line(text, 'mono', size);
    nodes.push(
      line.place(upright(margin, margin + size * CAP_HEIGHT.mono + i * size * 1.5), palette.ink),
    );
  });
  return nodes;
}

/**
 * Bars. The sound is set like a paragraph, read left to right and row by row,
 * and the title is its last line. Height is RMS against the loudest slice.
 * The louder a slice is, the heavier its bar.
 */
export function barsLayout(input: LayoutInput): PosterNode[] {
  const { width, height, shape, palette, envelope, figures, type, title } = input;
  const rows = BAR_ROWS[shape];
  const margin = 0.04 * width;
  const gap = 0.03 * width;
  const rowHeight = (height - 0.14 * width - rows * gap) / (rows + 1);
  const firstTop = height - 0.065 * width - rowHeight - rows * (rowHeight + gap);
  const perRow = envelope.rms.length / rows;
  const pitch = (width - 2 * margin) / perRow;
  const loudest = envelope.rms.reduce((a, b) => Math.max(a, b), 0);

  const nodes: PosterNode[] = [];
  let bars = '';
  for (let row = 0; row < rows; row++) {
    const baseline = firstTop + row * (rowHeight + gap) + rowHeight;
    nodes.push({
      kind: 'rect',
      x: margin,
      y: baseline,
      width: width - 2 * margin,
      height: 0.002 * width,
      fill: palette.secondary,
    });
    if (loudest === 0) continue;
    for (let i = 0; i < perRow; i++) {
      const value = envelope.rms[row * perRow + i] ?? 0;
      const barHeight = (value / loudest) * rowHeight;
      if (barHeight < 0.5) continue;
      const x = margin + i * pitch;
      const barWidth = pitch * (0.22 + (0.6 * value) / loudest);
      bars += `M${num(x)} ${num(baseline)}V${num(baseline - barHeight)}H${num(x + barWidth)}V${num(baseline)}Z`;
    }
  }
  if (bars) nodes.push({ kind: 'path', d: bars, fill: palette.ink });

  const fitted = fitTitle(type, title, {
    width: width - 2 * margin,
    height: rowHeight,
    depth: 0.05 * width,
    maxLines: 3,
  });
  if (fitted) {
    const top = height - 0.065 * width - fitted.height;
    nodes.push(...placeTitle(fitted, upright(margin, top), palette.ink));
  }

  const fields = [
    figures.name,
    figures.duration,
    figures.channels,
    figures.peak,
    figures.rms,
    figures.crest,
  ];
  nodes.push(
    ...spread(type, fields, width - 2 * margin, smallSize(width, height)).map(({ x, line }) =>
      line.place(upright(margin + x, 0.045 * width), palette.ink),
    ),
  );
  return nodes;
}

/** Sets fields on one line with equal gaps, first flush left and last flush right. */
function spread(type: Typesetter, fields: readonly string[], length: number, size: number) {
  const lines = fields.map((text) => type.line(text, 'mono', size));
  const used = lines.reduce((total, line) => total + line.width, 0);
  const gap = Math.max(size, (length - used) / (lines.length - 1));
  let x = 0;
  return lines.map((line) => {
    const placed = { x, line };
    x += line.width + gap;
    return placed;
  });
}
