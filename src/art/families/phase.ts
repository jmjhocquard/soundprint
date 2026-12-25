import { FIGURE_POINTS } from '../../audio/soundmap.ts';
import { type InkIndex, Lines, perInk } from '../geometry.ts';
import { smooth } from '../passage.ts';
import { type ArtInput, ease, type Family, lerp, reader } from '../types.ts';

/** More than this only turns a surface solid, and makes the page and the files slow. */
const MOST_POINTS = 240_000;

/** Left against right, the way an oscilloscope shows it. */
export const phase: Family = {
  id: 'phase',
  name: 'Phase',
  hint: 'The wave itself, left channel against right, as an oscilloscope draws it.',
  forms: [
    {
      id: 'figure',
      name: 'Figure',
      hint: 'Moments laid over each other as one large knot.',
      marks: ['mark.turn', 'mark.weight', 'mark.density', 'mark.opacity'],
    },
    {
      id: 'sheet',
      name: 'Contact sheet',
      hint: 'One small figure for each moment, in reading order.',
      marks: ['mark.turn', 'mark.weight', 'mark.density', 'mark.opacity'],
    },
    {
      id: 'column',
      name: 'Column',
      hint: 'Figures stacked through time, like slices of a solid.',
      marks: ['mark.turn', 'mark.across', 'mark.weight', 'mark.density', 'mark.opacity'],
    },
  ],
  params: [
    {
      id: 'count',
      label: 'Moments',
      min: 1,
      max: 128,
      step: 1,
      hint: 'How many moments are drawn.',
      vary: 0.05,
    },
    {
      id: 'between',
      label: 'In-betweens',
      min: 0,
      max: 60,
      step: 1,
      hint: 'Steps between moments. Many sweep out a surface. Many moments leave room for fewer.',
      vary: 0.1,
      forms: ['figure', 'column'],
    },
    {
      id: 'length',
      label: 'Length',
      min: 5,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How long the pen stays down at each one.',
      vary: 0.12,
    },
    {
      id: 'lag',
      label: 'Delay',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Delays the right channel. Opens up mono sound.',
      vary: 0.25,
    },
    {
      id: 'soften',
      label: 'Smoothing',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Removes high frequencies from the line.',
      vary: 0.1,
    },
    {
      id: 'size',
      label: 'Size',
      min: 20,
      max: 160,
      step: 1,
      unit: '%',
      hint: 'Size of each figure.',
      vary: 0.05,
      live: true,
    },
    {
      id: 'turn',
      label: 'Rotation',
      min: -180,
      max: 180,
      step: 1,
      unit: '°',
      hint: 'Turns each figure.',
      vary: 0.4,
    },
    {
      id: 'even',
      label: 'Even out',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Draws quiet moments as large as loud ones.',
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 0.2,
      max: 8,
      step: 0.1,
      hint: 'Line weight.',
      vary: 0.05,
      live: true,
    },
  ],
  draw(input) {
    const { passage, box, form, ink, dial, unit } = input;
    const get = reader(input.params);
    const wanted = Math.round(get('count'));
    // A contact sheet is always full, so it takes the nearest number that fills its rows.
    const sheet = form === 'sheet' ? fillRows(wanted, box) : null;
    const count = sheet ? sheet.columns * sheet.rows : wanted;
    const lines = perInk(() => new Lines());
    if (passage.silent) return [];

    // The figures run from the first sound to the last, so none is wasted on the silence around it.
    const heard = [...passage.loudness(64)].map((level) => level > 0.15);
    const first = Math.max(0, heard.indexOf(true)) / 64;
    const last = (heard.lastIndexOf(true) + 1 || 64) / 64;
    // A contact sheet samples evenly. The others choose, so dry percussion is not all gaps, and a
    // single figure swept between a few moments gets ones that differ.
    const tries = sheet ? count : Math.max(count, Math.min(count * 5, form === 'figure' ? 48 : 96));
    const traced = Array.from({ length: tries }, (_, i) =>
      trace(input, lerp(first, last, (i + 0.5) / tries)),
    );
    const moments: Loop[] = [];
    const chosen = sheet ? traced : pickMoments(traced, count, form === 'figure');
    for (const loop of chosen) {
      const before = moments.at(-1);
      moments.push(before && !sheet ? align(loop, before) : loop);
    }
    const loudest = moments.reduce((most, { reach }) => Math.max(most, reach), 0) || 1;
    const even = get('even') / 100;
    const size = get('size') / 100;

    const points = moments.reduce((sum, { xy }) => sum + xy.length / 2, 0);
    const between =
      form === 'sheet'
        ? 0
        : Math.min(Math.round(get('between')), Math.floor(MOST_POINTS / points) - 1);
    const inkOf = (time: number, level: number): InkIndex => {
      const at = passage.range.from + time * (passage.range.to - passage.range.from);
      return ink({
        time,
        pitch:
          ((passage.map.centroid[Math.min(2047, Math.floor(at * 2048))] as number) - 0.12) * 1.6,
        level,
      });
    };
    // Side by side, quiet figures still have to read as figures. Swept into one, they keep their size.
    const least = sheet ? 0.34 : 0;
    const scaleOf = (reach: number) => {
      const level = Math.max(reach / loudest, 0.0005);
      return lerp(least + (1 - least) * level, 1, level < SILENCE ? 0 : even) / level / loudest;
    };
    const place = layOut(form, moments, scaleOf, box, size, sheet);

    moments.forEach((moment, i) => {
      const next = moments[i + 1];
      // A gap stays a gap. Figures only sweep between moments that both sound.
      const quiet = moment.reach < loudest * SILENCE;
      const steps = next && !quiet && next.reach >= loudest * SILENCE ? between : 0;
      if (quiet && !sheet) return;
      for (let step = 0; step <= steps; step++) {
        const mix = step / (steps + 1);
        const time = next ? lerp(moment.time, next.time, mix) : moment.time;
        const { x, y, squash, ...at } = place(i + mix);
        const radius = (at.radius * dial('size', time)) / get('size');
        const weight = dial('weight', time) * unit;
        if (moment.reach < 1e-5) {
          // Silence on an oscilloscope is a point.
          const point = lines.of(inkOf(time, 0)).begin(weight * 1.6, time);
          point.to(x, y);
          point.to(x + unit / 24, y);
          continue;
        }
        const own = scaleOf(moment.reach) * radius;
        const other = next && steps ? scaleOf(next.reach) * radius : own;
        const line = lines.of(inkOf(time, moment.reach / loudest)).begin(weight, time);
        for (let p = 0; p < moment.xy.length; p += 2) {
          const ax = (moment.xy[p] as number) * own;
          const ay = (moment.xy[p + 1] as number) * own;
          const bx = steps && next ? (next.xy[p] as number) * other : ax;
          const by = steps && next ? (next.xy[p + 1] as number) * other : ay;
          line.to(x + lerp(ax, bx, mix), y + lerp(ay, by, mix) * squash);
        }
      }
    });
    return lines.layers({ smooth: true, closed: true });
  },
};

/** Below this share of the loudest moment there is nothing worth drawing large. */
const SILENCE = 0.012;

interface Loop {
  time: number;
  /** Closed, around the middle of its own extent. */
  xy: Float32Array;
  /** Half the longer side of its extent. */
  reach: number;
}

/** One moment as a closed path around zero, turned so that mono stands upright. */
function trace({ passage, params }: ArtInput, time: number): Loop {
  const get = reader(params);
  const pairs = passage.figure(time);
  const lag = Math.round((get('lag') / 100) * 96);
  const room = FIGURE_POINTS - lag;
  const wanted = Math.max(24, Math.round(room * (get('length') / 100)));
  const left = new Float32Array(FIGURE_POINTS);
  const right = new Float32Array(FIGURE_POINTS);
  for (let i = 0; i < FIGURE_POINTS; i++) {
    left[i] = pairs[i * 2] as number;
    right[i] = pairs[i * 2 + 1] as number;
  }
  const sigma = (get('soften') / 100) ** 1.5 * 26;
  const l = smooth(left, FIGURE_POINTS, 1, sigma);
  const r = smooth(right, FIGURE_POINTS, 1, sigma).subarray(lag);
  const { start, length } = findLoop(l, r, room, wanted, Math.max(2, Math.round(sigma)));

  // A smoothed line bends slowly, so it looks the same drawn through fewer points.
  const stride = Math.min(Math.max(1, Math.floor(sigma / 2)), Math.floor(wanted / 24));
  const count = Math.ceil(wanted / stride);
  const angle = ((get('turn') - 45) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const read = (track: Float32Array, share: number) => {
    const at = start + share * length;
    const i = Math.min(room - 2, Math.floor(at));
    const value = lerp(track[i] as number, track[i + 1] as number, at - i);
    // What is left of the gap is closed over the second half, too gently to see.
    const gap = (track[Math.min(room - 1, start + length)] as number) - (track[start] as number);
    return value - gap * ease((share - 0.5) * 2);
  };
  const xy = new Float32Array(count * 2);
  const low = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  const high = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (let i = 0; i < count; i++) {
    const [a, b] = [read(l, i / count), read(r, i / count)];
    const point = [a * cos + b * sin, a * sin - b * cos];
    for (const axis of [0, 1]) {
      const value = point[axis] as number;
      xy[i * 2 + axis] = value;
      low[axis] = Math.min(low[axis] as number, value);
      high[axis] = Math.max(high[axis] as number, value);
    }
  }
  const middle = [0, 1].map((axis) => ((low[axis] as number) + (high[axis] as number)) / 2);
  for (let i = 0; i < xy.length; i++) (xy[i] as number) -= middle[i % 2] as number;
  const reach =
    Math.max((high[0] as number) - (low[0] as number), (high[1] as number) - (low[1] as number)) /
    2;
  return { time, xy, reach };
}

/**
 * The stretch, close to the length asked for, that ends nearest to where it
 * began and heading the same way. Pitched sound repeats, so it nearly always
 * has one, and the figure closes like a figure on a real oscilloscope. The gap
 * is judged against how far the stretch swings, or silence would always win.
 */
function findLoop(l: Float32Array, r: Float32Array, room: number, wanted: number, chord: number) {
  const step = Math.max(1, Math.floor(room / 256));
  const longest = Math.min(room - 1, Math.round(wanted * 1.2));
  const shortest = Math.min(longest, Math.round(wanted * 0.72));
  const swing = [l, r].map(spreadOf);
  let best = { start: 0, length: longest, cost: Number.POSITIVE_INFINITY };
  for (let length = shortest; length <= longest; length += step) {
    const slack = Math.min(room - 1 - length - chord, Math.round(wanted * 0.5));
    for (let start = 0; start <= Math.max(0, slack); start += step) {
      const end = start + length;
      let cost = 0;
      for (const track of [l, r]) {
        const gap = (track[end] as number) - (track[start] as number);
        const after = (track[Math.min(room - 1, end + chord)] as number) - (track[end] as number);
        const heading = (track[start + chord] as number) - (track[start] as number);
        cost += gap ** 2 + (after - heading) ** 2;
      }
      const spread = swing.reduce((sum, of) => sum + of(start, end), 0);
      if (!(spread > 1e-12)) continue;
      cost /= spread;
      if (cost < best.cost) best = { start, length, cost };
    }
  }
  return best;
}

/** One moment from each equal part of the passage: its loudest, or the one least like those before. */
function pickMoments(loops: readonly Loop[], count: number, unlike: boolean): Loop[] {
  const loudest = loops.reduce((most, { reach }) => Math.max(most, reach), 0);
  const chosen: { loop: Loop; outline: number[] }[] = [];
  for (let part = 0; part < count; part++) {
    const from = Math.round((part / count) * loops.length);
    const to = Math.round(((part + 1) / count) * loops.length);
    const heard = loops
      .slice(from, to)
      .filter(({ reach }) => reach > loudest * 0.1)
      .map((loop) => ({ loop, outline: outlineOf(loop) }));
    const apart = (a: number[]) =>
      Math.min(
        ...chosen.map(({ outline }) =>
          a.reduce((sum, v, k) => sum + (v - (outline[k] ?? 0)) ** 2, 0),
        ),
      );
    const [first, ...others] = heard;
    if (!first) continue;
    chosen.push(
      others.reduce((best, next) => {
        // Nothing to compare the first one with, so it is the loudest.
        if (!unlike || chosen.length === 0) return next.loop.reach > best.loop.reach ? next : best;
        return apart(next.outline) > apart(best.outline) ? next : best;
      }, first),
    );
  }
  return chosen.length ? chosen.map(({ loop }) => loop) : loops.slice(0, count);
}

/** How far a loop reaches in twelve directions, and how long its line is, whatever its size. */
function outlineOf({ xy, reach }: Loop): number[] {
  const values = new Array<number>(13).fill(0);
  for (let i = 0; i < xy.length; i += 2) {
    const [x, y] = [(xy[i] as number) / reach, (xy[i + 1] as number) / reach];
    for (let d = 0; d < 12; d++) {
      const angle = (d / 12) * Math.PI * 2;
      values[d] = Math.max(values[d] as number, x * Math.cos(angle) + y * Math.sin(angle));
    }
    const next = (i + 2) % xy.length;
    const step = Math.hypot((xy[next] as number) / reach - x, (xy[next + 1] as number) / reach - y);
    (values[12] as number) += step * 0.06;
  }
  return values;
}

/** Variance of any stretch of a track, at the cost of one pass over it. */
function spreadOf(track: Float32Array): (from: number, to: number) => number {
  const sums = new Float64Array(track.length + 1);
  const squares = new Float64Array(track.length + 1);
  for (let i = 0; i < track.length; i++) {
    const value = track[i] as number;
    sums[i + 1] = (sums[i] as number) + value;
    squares[i + 1] = (squares[i] as number) + value * value;
  }
  return (from, to) => {
    const mean = ((sums[to] as number) - (sums[from] as number)) / (to - from);
    return ((squares[to] as number) - (squares[from] as number)) / (to - from) - mean * mean;
  };
}

/** Turns a loop's starting point, or its direction, so it follows the one before without twisting. */
function align(loop: Loop, before: Loop): Loop {
  const count = loop.xy.length / 2;
  const every = Math.max(1, Math.floor(count / 48));
  const [own, other] = [1 / (loop.reach || 1), 1 / (before.reach || 1)];
  let best = { shift: 0, way: 1, cost: Number.POSITIVE_INFINITY };
  for (const way of [1, -1]) {
    for (let shift = 0; shift < count; shift++) {
      let cost = 0;
      for (let i = 0; i < count; i += every) {
        const j = (((shift + way * i) % count) + count) % count;
        cost +=
          ((loop.xy[j * 2] as number) * own - (before.xy[i * 2] as number) * other) ** 2 +
          ((loop.xy[j * 2 + 1] as number) * own - (before.xy[i * 2 + 1] as number) * other) ** 2;
      }
      if (cost < best.cost) best = { shift, way, cost };
    }
  }
  const xy = new Float32Array(loop.xy.length);
  for (let i = 0; i < count; i++) {
    const j = (((best.shift + best.way * i) % count) + count) % count;
    xy[i * 2] = loop.xy[j * 2] as number;
    xy[i * 2 + 1] = loop.xy[j * 2 + 1] as number;
  }
  return { ...loop, xy };
}

/** Rows and columns of near-square cells, as close to `count` as full rows allow. */
function fillRows(count: number, { width, height }: ArtInput['box']) {
  let best = { columns: 1, rows: count, score: Number.POSITIVE_INFINITY };
  for (let columns = 1; columns <= count; columns++) {
    for (const rows of [Math.floor(count / columns), Math.ceil(count / columns)]) {
      const shape = Math.abs(Math.log(width / columns / (height / rows)));
      const score = shape + Math.abs(columns * rows - count) / count;
      if (score < best.score) best = { columns, rows, score };
    }
  }
  return best;
}

function layOut(
  form: string,
  moments: readonly Loop[],
  scaleOf: (reach: number) => number,
  box: ArtInput['box'],
  size: number,
  sheet: { columns: number; rows: number } | null,
) {
  const { x, y, width, height } = box;
  const count = moments.length;
  if (sheet) {
    const { columns, rows } = sheet;
    const [w, h] = [width / columns, height / rows];
    return (i: number) => ({
      x: x + ((i % columns) + 0.5) * w,
      y: y + (Math.floor(i / columns) + 0.5) * h,
      radius: (Math.min(w, h) / 2) * 0.92 * size,
      squash: 1,
    });
  }
  if (form === 'column') {
    const radius = Math.min(width, height) * 0.4 * size;
    const squash = 0.42;
    const room = Math.max(0, height - radius * squash * 2);
    return (i: number) => ({
      x: x + width / 2,
      y: y + radius * squash + (count > 1 ? (i / (count - 1)) * room : room / 2),
      radius,
      squash,
    });
  }
  // One figure fills the frame, whatever its proportions.
  const widest = [0, 1].map((axis) =>
    moments.reduce((most, { xy, reach }) => {
      const scale = scaleOf(reach);
      for (let i = axis; i < xy.length; i += 2)
        most = Math.max(most, Math.abs(xy[i] as number) * scale);
      return most;
    }, 1e-9),
  ) as [number, number];
  const radius = Math.min(width / 2 / widest[0], height / 2 / widest[1]) * 0.985 * size;
  return () => ({ x: x + width / 2, y: y + height / 2, radius, squash: 1 });
}
