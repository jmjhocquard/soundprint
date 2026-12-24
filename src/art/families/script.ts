import { perInk, Shapes } from '../geometry.ts';
import { type Frame, frameOf, toPage } from '../local.ts';
import { type ArtInput, clamp, type Family, lerp, reader } from '../types.ts';

type Point = [number, number];
/** One movement of the pen, as the corners of a smooth curve. */
type Stroke = readonly Point[];

/** A sign: its strokes stand on a line at y = 0, up is negative, one is the height of a small letter. */
interface Sign {
  strokes: Stroke[];
  dots: Point[];
}

/** What is written: one moment of the sound, reduced to a few steps so that signs come back. */
interface Heard {
  time: number;
  pitch: number;
  level: number;
  /** How strong lows, low middles, high middles and highs are in it, 0 to 2 each. */
  parts: [number, number, number, number];
  rising: boolean;
  /** Starts a part of the music, and is written large. */
  first: boolean;
  /** Too quiet for a sign: a space. */
  silent: boolean;
}

/** An invented writing. */
export const script: Family = {
  id: 'script',
  name: 'Script',
  hint: 'An invented writing: each moment is a sign built from its lows, middles and highs, so equal sounds write equal signs.',
  forms: [
    {
      id: 'page',
      name: 'Page',
      hint: 'Written in lines from left to right. Quiet moments are spaces, and new parts start large.',
      marks: ['mark.across', 'mark.down', 'mark.opacity'],
      start: {
        params: { signs: 150, lines: 100, weight: 17, nib: 38, contrast: 78, slant: 4, split: 0 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
    {
      id: 'signs',
      name: 'Signs',
      hint: 'The sheet cut into a few equal moments, one huge sign for each.',
      marks: ['mark.across', 'mark.down', 'mark.opacity'],
      start: {
        params: { signs: 6, lines: 150, weight: 32, nib: 38, contrast: 90, slant: 0, split: 16 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'signs',
      label: 'Signs',
      min: 1,
      max: 480,
      step: 1,
      hint: 'Equal moments the music is cut into. One sign for each.',
    },
    {
      id: 'lines',
      label: 'Size',
      min: 50,
      max: 150,
      step: 1,
      unit: '%',
      hint: 'Size of the signs in the room they have.',
      vary: 0.05,
      live: true,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 4,
      max: 34,
      step: 0.5,
      unit: '%',
      hint: 'Width of the pen, as a share of the height of a sign.',
      vary: 0.06,
      live: true,
    },
    {
      id: 'nib',
      label: 'Nib angle',
      min: -80,
      max: 80,
      step: 1,
      unit: '°',
      hint: 'How the broad pen is held. It decides which strokes are thick.',
      vary: 0.12,
      live: true,
    },
    {
      id: 'contrast',
      label: 'Contrast',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Difference between thick and thin strokes.',
      live: true,
    },
    {
      id: 'split',
      label: 'Split',
      min: 0,
      max: 80,
      step: 1,
      unit: '%',
      hint: 'Splits the pen, so that every stroke is drawn double.',
      vary: 0,
    },
    {
      id: 'slant',
      label: 'Slant',
      min: -30,
      max: 30,
      step: 1,
      unit: '°',
      hint: 'Leans the signs.',
      live: true,
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const shapes = perInk(() => new Shapes());
    if (input.form === 'signs') writeLarge(input, frame, shapes);
    else writePage(input, frame, shapes);
    return toPage(shapes.layers(), input.box, input.unit, frame);
  },
};

type Sink = ReturnType<typeof perInk<Shapes>>;

function listen({ passage, reading }: ArtInput, count: number): Heard[] {
  const grid = passage.grid(count, 4, reading);
  const loud = passage.loudness(count);
  const tone = passage.track(passage.map.centroid, count);
  const [dull, bright] = [Math.min(...tone), Math.max(...tone)];
  const [softest, loudest] = [Math.min(...loud), Math.max(...loud)];
  const at = (t: number, part: number) => grid.values[part * count + t] as number;
  // Each register is judged against its own usual level, so that no stroke is always there.
  const steps = [0, 1, 2, 3].map((part) => {
    const sorted = Array.from({ length: count }, (_, t) => at(t, part)).sort((a, b) => a - b);
    const cut = (share: number) => sorted[Math.floor((count - 1) * share)] as number;
    return [Math.max(0.05, cut(0.33)), Math.max(0.1, cut(0.7))] as const;
  });
  const sections = passage.sections().slice(0, -1);
  return Array.from({ length: count }, (_, t) => {
    const parts = steps.map(([some, much], part) => {
      const level = at(t, part);
      return level > much ? 2 : level > some ? 1 : 0;
    }) as Heard['parts'];
    return {
      time: (t + 0.5) / count,
      pitch: ((tone[t] as number) - dull) / Math.max(0.05, bright - dull),
      level: ((loud[t] as number) - softest) / Math.max(0.05, loudest - softest),
      parts,
      rising: t === 0 || (tone[t] as number) >= (tone[t - 1] as number),
      first: sections.some((start) => Math.floor(start * count + 1e-6) === t),
      silent: (loud[t] as number) < 0.4,
    };
  });
}

/** The rules of the writing. Every part of the sound owns one place in the sign. */
function build({ parts, rising }: Heard): Sign {
  const [low, body, voice, high] = parts;
  const strokes: Stroke[] = [];
  const dots: Point[] = [];
  const foot = low === 2 ? 0.62 : 0;
  const head = high === 2 ? -1.72 : high === 1 ? -1.22 : -1;
  // Sound that gets brighter writes to the right of the stem, sound that gets duller to the left.
  const side = rising ? 1 : -1;
  const turned = (stroke: Stroke): Stroke => stroke.map(([x, y]) => [x * side, y] as Point);

  // The stem. Highs make it tall, lows give it a tail.
  strokes.push(
    low === 2
      ? [
          [0, head],
          [0, -0.6],
          [0.02, 0.1],
          [-0.04, foot],
          [-0.3, foot + 0.1],
          [-0.5, foot - 0.08],
        ]
      : low === 1
        ? [
            [0, head],
            [0, -0.7],
            [0, -0.22],
            [0.12, 0.02],
            [0.36, -0.06],
          ]
        : [
            [0, head],
            [0, -0.5],
            [0, 0],
          ],
  );
  // The bowl hangs on the middle of the stem.
  if (body === 2) {
    strokes.push(
      turned([
        [0, -0.86],
        [0.34, -1.04],
        [0.78, -0.84],
        [0.8, -0.3],
        [0.5, 0.03],
        [0.06, -0.06],
      ]),
    );
  } else if (body === 1) {
    strokes.push(
      turned([
        [0, -0.78],
        [0.3, -1.02],
        [0.64, -0.92],
        [0.68, -0.5],
        [0.66, 0],
      ]),
    );
  }
  // The voice crosses it.
  if (voice === 2) {
    strokes.push([
      [-0.42 * side, -1.0],
      [-0.1 * side, -1.1],
      [0.2 * side, -0.94],
      [0.52 * side, -1.06],
    ]);
  } else if (voice === 1) {
    strokes.push([
      [-0.3, -0.42],
      [0, -0.5],
      [0.34, -0.46],
    ]);
  }
  // Highs leave a flag at the top, or a point beside it.
  if (high === 2)
    strokes.push([
      [0, head + 0.05],
      [0.2 * side, head - 0.1],
      [0.44 * side, head + 0.14],
    ]);
  if (high === 1 && body < 2) dots.push([0.42 * side, -1.42]);
  // A voice alone gets a second stem.
  if (voice === 2 && body === 0)
    strokes.push(
      turned([
        [0.44, -0.98],
        [0.46, -0.5],
        [0.42, 0],
      ]),
    );
  if (low + body + voice + high === 0) {
    return {
      strokes: [
        [
          [0, -0.6],
          [0.16, -0.7],
          [0.34, -0.5],
          [0.5, -0.62],
        ],
      ],
      dots,
    };
  }
  return { strokes, dots };
}

const slantOf = (dial: ArtInput['dial'], time: number) =>
  Math.tan((dial('slant', time) * Math.PI) / 180);

/** Extent of a sign once it leans, without the width of the pen. */
function boundsOf({ strokes, dots }: Sign, slant: number) {
  const all = [...strokes.flat(), ...dots];
  const xs = all.map(([x, y]) => x - y * slant);
  const ys = all.map(([, y]) => y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

/** Writes one sign with its foot at a point. */
function write(
  { dial, params, ink: inkOf }: ArtInput,
  shapes: Sink,
  heard: Heard,
  sign: Sign,
  x: number,
  y: number,
  size: number,
): void {
  const { time, pitch, level } = heard;
  const get = reader(params);
  const collector = shapes.of(inkOf({ time, pitch, level }));
  const pen = (dial('weight', time) / 100) * size * 1.35;
  const nib = (dial('nib', time) * Math.PI) / 180;
  const thin = 1 - dial('contrast', time) / 100;
  const slant = slantOf(dial, time);
  const place = ([px, py]: Point): Point => [x + (px - py * slant) * size, y + py * size];
  const steps = Math.max(5, Math.min(16, Math.round(size / 8)));

  for (const stroke of sign.strokes) {
    const points = stroke.map(place);
    const xy: number[] = [];
    // Catmull and Rom (1974): a curve that goes through every corner.
    for (let i = 0; i < points.length - 1; i++) {
      const at = (k: number) => points[clamp(k, 0, points.length - 1)] as Point;
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      for (let s = i ? 1 : 0; s <= steps; s++) {
        const t = s / steps;
        for (const axis of [0, 1] as const) {
          xy.push(
            0.5 *
              (2 * b[axis] +
                (c[axis] - a[axis]) * t +
                (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t * t +
                (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t ** 3),
          );
        }
      }
    }
    // A broad nib is a short straight edge. What it sweeps between two places is a strip.
    const [nx, ny] = [(Math.cos(nib) * pen) / 2, (-Math.sin(nib) * pen) / 2];
    const round = (pen * lerp(0.07, 1, thin)) / 2;
    // A split nib is two narrow ones side by side, with paper between their lines.
    const split = get('split') / 100;
    for (const [from, to] of split > 0.02
      ? [
          [-1, -split],
          [split, 1],
        ]
      : [[-1, 1]]) {
      const middle = ((from as number) + (to as number)) / 2;
      const reach = ((to as number) - (from as number)) / 2;
      const path = xy.map((value, k) => value + (k % 2 ? ny : nx) * middle);
      sweep(collector, time, path, nx * reach, ny * reach, round * reach);
    }
  }
  for (const [px, py] of sign.dots.map(place)) {
    const r = pen * 0.62;
    // The pen set down for a point leaves a tilted square.
    collector.add(time, [px, py - r, px + r, py, px, py + r, px - r, py]);
  }
}

/** The outline of a line of even width. */
function hairline(xy: readonly number[], half: number): number[] {
  const count = xy.length / 2;
  const front: number[] = [];
  const back: number[] = [];
  for (let i = 0; i < count; i++) {
    const [a, b] = [Math.max(0, i - 1) * 2, Math.min(count - 1, i + 1) * 2];
    const dx = (xy[b] as number) - (xy[a] as number);
    const dy = (xy[b + 1] as number) - (xy[a + 1] as number);
    const long = Math.hypot(dx, dy) || 1;
    const [ox, oy] = [(-dy / long) * half, (dx / long) * half];
    const [x, y] = [xy[i * 2] as number, xy[i * 2 + 1] as number];
    front.push(x + ox, y + oy);
    back.unshift(x - ox, y - oy);
  }
  return [...front, ...back];
}

/** All outlines go round the same way, so that strokes add up where they cross. */
function fill(shapes: Shapes, time: number, outline: number[]): void {
  let area = 0;
  const count = outline.length;
  for (let i = 0; i < count; i += 2) {
    area +=
      (outline[i] as number) * (outline[(i + 3) % count] as number) -
      (outline[(i + 2) % count] as number) * (outline[i + 1] as number);
  }
  if (area < 0) {
    const turned: number[] = [];
    for (let i = count - 2; i >= 0; i -= 2)
      turned.push(outline[i] as number, outline[i + 1] as number);
    shapes.add(time, turned);
  } else if (area > 0) shapes.add(time, outline);
}

/**
 * What a flat nib covers on its way along a line: everything between the paths
 * of its two ends. It is cut where the nib changes from one side of its path to
 * the other, and gets a hairline of its own width where it moves edge on.
 */
function sweep(
  shapes: Shapes,
  time: number,
  xy: readonly number[],
  nx: number,
  ny: number,
  round: number,
): void {
  const count = xy.length / 2;
  fill(shapes, time, hairline(xy, round));
  let start = 0;
  let side = 0;
  for (let i = 1; i <= count; i++) {
    const here = i * 2;
    const next =
      i === count
        ? 0
        : Math.sign(
            nx * ((xy[here + 1] as number) - (xy[here - 1] as number)) -
              ny * ((xy[here] as number) - (xy[here - 2] as number)),
          );
    if (next === side || side === 0) {
      if (i < count) side = next;
      if (i < count) continue;
    }
    const outline: number[] = [];
    for (let k = start; k < i; k++)
      outline.push((xy[k * 2] as number) + nx, (xy[k * 2 + 1] as number) + ny);
    for (let k = i - 1; k >= start; k--)
      outline.push((xy[k * 2] as number) - nx, (xy[k * 2 + 1] as number) - ny);
    fill(shapes, time, outline);
    [start, side] = [i - 1, next];
  }
}

function writePage(input: ArtInput, frame: Frame, shapes: Sink): void {
  const { dial } = input;
  const get = reader(input.params);
  const heard = listen(input, Math.round(get('signs')));
  const signs = heard.map(build);
  // A quiet moment is a space, and any number of them in a row is one wide space.
  const advance = (i: number, size: number) => {
    const one = heard[i] as Heard;
    if (one.silent) return heard[i - 1]?.silent ? size * 0.15 : size * 0.8;
    const { left, right } = boundsOf(signs[i] as Sign, slantOf(dial, one.time));
    return (right - left + 0.42) * size * (one.first ? 2.1 : 1);
  };
  const lead = 3.3;
  // The largest writing that still fits all signs on the sheet.
  const set = (size: number) => {
    const lines: { from: number; to: number; width: number }[] = [];
    let line = { from: 0, to: 0, width: 0 };
    for (let i = 0; i < heard.length; i++) {
      const step = advance(i, size);
      if (line.width + step > frame.width && line.to > line.from) {
        lines.push(line);
        line = { from: i, to: i, width: 0 };
      }
      line.to = i + 1;
      line.width += step;
    }
    lines.push(line);
    return lines;
  };
  let [small, large] = [0.5, frame.short];
  for (let i = 0; i < 24; i++) {
    const size = (small + large) / 2;
    const fits =
      set(size).length * lead * size <= frame.height &&
      heard.every((_, k) => advance(k, size) <= frame.width);
    if (fits) small = size;
    else large = size;
  }
  const lines = set(small);
  const step = frame.height / lines.length;
  const sizeAt = (time: number) =>
    Math.min(small * (dial('lines', time) / 100), (step / lead) * 1.2);
  lines.forEach(({ from, to, width }, row) => {
    // Lines are set to the full width, but the last one stays as it falls.
    const loose =
      row === lines.length - 1 || to - from < 2 ? 0 : (frame.width - width) / (to - from - 1);
    let x = 0;
    const y = (row + 0.62) * step;
    for (let i = from; i < to; i++) {
      const [one, sign] = [heard[i] as Heard, signs[i] as Sign];
      const own = advance(i, small);
      const size = sizeAt(one.time);
      if (!one.silent) {
        const { left, right, top, bottom } = boundsOf(sign, slantOf(dial, one.time));
        const pen = (dial('weight', one.time) / 100) * 0.72 + 0.045;
        const drop = one.first ? 0.35 : 0;
        // The first sign of a part is large, as far as the edges of the sheet allow.
        const above = (y / size + drop) / (pen - top);
        const below = ((frame.height - y) / size - drop) / (pen + Math.max(0, bottom));
        const scale = size * Math.min(one.first ? 1.7 : 1, above, below);
        const middle = x + own / 2 - ((left + right) / 2) * scale;
        const [least, most] = [(pen - left) * scale, frame.width - (pen + right) * scale];
        const place = Math.max(least, Math.min(most, middle));
        write(input, shapes, one, sign, place, y + drop * size, scale);
      }
      x += own + loose;
    }
  });
}

function writeLarge(input: ArtInput, frame: Frame, shapes: Sink): void {
  const get = reader(input.params);
  const count = Math.round(get('signs'));
  const heard = listen(input, count);
  let columns = 1;
  let best = 0;
  for (let c = 1; c <= count; c++) {
    const size = Math.min(frame.width / c, frame.height / Math.ceil(count / c) / 1.45);
    if (size > best) [best, columns] = [size, c];
  }
  const rows = Math.ceil(count / columns);
  const [w, h] = [frame.width / columns, frame.height / rows];
  heard.forEach((one, i) => {
    // A huge sign for a moment needs a body, so its strongest register is always written.
    const strongest = one.parts.indexOf(Math.max(...one.parts));
    const parts = one.parts.map((part, k) => (k === strongest ? 2 : part)) as Heard['parts'];
    const sign = build({ ...one, parts });
    const { left, right, top, bottom } = boundsOf(sign, slantOf(input.dial, one.time));
    const pen = (input.dial('weight', one.time) / 100) * 0.72 + 0.045;
    // Every sign fills its own field, as a stamp or a seal does.
    const size =
      Math.min(w / (right - left + pen * 2), h / (bottom - top + pen * 2)) *
      (input.dial('lines', one.time) / 150) *
      lerp(0.8, 1, one.level);
    const [cx, cy] = [((i % columns) + 0.5) * w, (Math.floor(i / columns) + 0.5) * h];
    write(
      input,
      shapes,
      one,
      sign,
      cx - ((left + right) / 2) * size,
      cy - ((top + bottom) / 2) * size,
      size,
    );
  });
}
