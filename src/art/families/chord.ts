import { perInk, Shapes } from '../geometry.ts';
import { loudParts } from '../levels.ts';
import { type Passage, smooth } from '../passage.ts';
import { areaOf, clip, type Outline } from '../polygon.ts';
import { type Family, lerp, reader } from '../types.ts';

const TAU = Math.PI * 2;
const NOTES = 12;

/** Harmony as figures between the twelve notes. */
export const chord: Family = {
  id: 'chord',
  name: 'Harmony',
  hint: 'The twelve notes stand round the frame like the hours of a clock. The strongest ones of each moment are joined.',
  forms: [
    {
      id: 'nest',
      name: 'Nest',
      hint: 'One frame per moment, the first on top in the middle, the last behind them at the rim.',
      marks: ['mark.opacity'],
      start: {
        params: { moments: 22, notes: 4, weight: 62, soften: 25, frame: 100, turn: 0, hole: 6 },
        reading: { floor: 0, contrast: 1 },
      },
    },
  ],
  params: [
    { id: 'moments', label: 'Moments', min: 8, max: 160, step: 1, hint: 'How many frames.' },
    {
      id: 'notes',
      label: 'Notes',
      min: 3,
      max: 6,
      step: 1,
      hint: 'The most corners a figure has. Rich harmony uses them all.',
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 45,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Heaviest line, as a share of its room.',
      live: true,
    },
    {
      id: 'soften',
      label: 'Smoothing',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Holds each harmony for longer.',
    },
    {
      id: 'frame',
      label: 'Frame',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'From a circle to the full frame.',
    },
    {
      id: 'turn',
      label: 'Rotation',
      min: -180,
      max: 180,
      step: 1,
      unit: '°',
      hint: 'Turns the clock, so that another note stands at the top.',
      vary: 0.3,
      live: true,
    },
    {
      id: 'hole',
      label: 'Centre',
      min: 0,
      max: 40,
      step: 1,
      unit: '%',
      hint: 'Open space in the middle.',
    },
  ],
  draw(input) {
    const { passage, box, params, ink: inkOf, dial, reading, unit } = input;
    if (passage.silent) return [];
    const get = reader(params);
    const moments = Math.round(get('moments'));
    const tracks = notesOf(passage, moments, get('soften') / 100);
    const loud = loudParts(passage, moments, reading);
    const frame = get('frame') / 100;
    /** Where a note stands on a sheet from -1 to 1: on the circle, or on the frame with every third note in a corner. */
    const stand = (note: number, time: number): [number, number] => {
      const round = (((note / NOTES + dial('turn', time) / 360) % 1) + 1) % 1;
      const angle = (round - 0.375) * TAU;
      const side = Math.floor(round * 4) % 4;
      const on = (round * 4 - Math.floor(round * 4)) * 2 - 1;
      const [x, y] = [
        [on, -1],
        [1, on],
        [-on, 1],
        [-1, -on],
      ][side] as [number, number];
      return [lerp(Math.cos(angle), x, frame), lerp(Math.sin(angle), y, frame)];
    };
    const figures = figuresOf(tracks, moments, Math.round(get('notes')));
    const shapes = perInk(() => new Shapes());

    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    const hole = get('hole') / 100;
    const step = (1 - hole) / moments;
    const room = (Math.min(box.width, box.height) / 2) * step;
    const paper = Math.max(unit, room * 0.35);
    /** Figures nearer the middle. They lie on top of the later ones, inside a line of paper. */
    const above: Outline[] = [];
    for (let m = 0; m < moments; m++) {
      const time = (m + 0.5) / moments;
      const notes = inOrder(figures[m] as number[]);
      if (notes.length < 3) continue;
      const level = loud[m] as number;
      const outer = hole + step * (m + 1);
      const corners = notes.map((note) => stand(note, time));
      const figure = corners.flatMap(([x, y]) => [
        cx + (x * outer * box.width) / 2,
        cy + (y * outer * box.height) / 2,
      ]);
      const width = room * (dial('weight', time) / 50) * (0.3 + 0.7 * level);
      const hair = 0.3 * unit;
      notes.forEach((note, i) => {
        const ink = inkOf({ time, pitch: note / NOTES, level });
        let left = [strip(figure, i, width, hair)];
        for (const other of above) left = left.flatMap((part) => outside(part, other, paper, hair));
        for (const part of left) if (areaOf(part) > unit * unit) shapes.of(ink).add(time, part);
      });
      above.push(figure);
    }
    return shapes.layers();
  },
};

/** A side of a convex figure that turns clockwise: a point on it and the way in. */
function sideOf(figure: Outline, i: number): [number, number, number, number] {
  const count = figure.length / 2;
  const [a, b] = [((i + count) % count) * 2, ((i + 1) % count) * 2];
  const [x, y] = [figure[a] as number, figure[a + 1] as number];
  const [dx, dy] = [(figure[b] as number) - x, (figure[b + 1] as number) - y];
  const long = Math.hypot(dx, dy) || 1;
  return [x, y, -dy / long, dx / long];
}

/** The strip along one side of a figure, mitred where it meets the next ones. */
function strip(figure: Outline, i: number, width: number, hair: number): Outline {
  const [x, y, nx, ny] = sideOf(figure, i);
  let out = clip(figure, x + nx * width, y + ny * width, -nx, -ny);
  const [, , ax, ay] = sideOf(figure, i - 1);
  out = clip(out, x, y, ax - nx, ay - ny);
  const [ex, ey, bx, by] = sideOf(figure, i + 1);
  const [mx, my] = [bx - nx, by - ny];
  const long = Math.hypot(mx, my) || 1;
  // One of two strips reaches under the other, or a hair of paper shows between them.
  return clip(out, ex - (mx / long) * hair, ey - (my / long) * hair, mx, my);
}

/** The parts of a convex outline outside another one and the paper around it. */
function outside(part: Outline, other: Outline, paper: number, hair: number): Outline[] {
  const out: Outline[] = [];
  let rest = part;
  for (let i = 0; i < other.length / 2 && rest.length; i++) {
    const [x, y, nx, ny] = sideOf(other, i);
    const [px, py] = [x - nx * paper, y - ny * paper];
    const free = clip(rest, px, py, -nx, -ny);
    if (free.length) out.push(free);
    rest = clip(rest, px - nx * hair, py - ny * hair, nx, ny);
  }
  // Untouched, so it stays whole.
  return rest.length ? out : [part];
}

/** How strongly each of the twelve notes sounds, through `count` parts. */
function notesOf(passage: Passage, count: number, soften: number): Float32Array[] {
  const columns = passage.map.chroma.length / NOTES;
  return Array.from({ length: NOTES }, (_, note) => {
    const source = Float32Array.from(
      { length: columns },
      (_, c) => passage.map.chroma[c * NOTES + note] as number,
    );
    const track = passage.track(source, count);
    return soften > 0 ? smooth(track, count, 1, soften * 0.08 * count) : track;
  });
}

/**
 * The notes of each moment, strongest first. Neighbouring semitones are often
 * one note that leaks, and make a sliver of a figure, so each is at least a
 * whole tone from the others.
 */
function figuresOf(tracks: readonly Float32Array[], moments: number, most: number): number[][] {
  let held: number[] = [];
  return Array.from({ length: moments }, (_, m) => {
    // A note that is already part of the figure stays until another is clearly stronger.
    const strength = tracks.map(
      (track, note) => (track[m] as number) * (held.includes(note) ? 1.35 : 1),
    );
    const order = [...strength.keys()]
      .filter((note) => (strength[note] as number) > 1e-6)
      .sort((a, b) => (strength[b] as number) - (strength[a] as number) || a - b);
    const chosen: number[] = [];
    for (const note of order) {
      // Rich harmony gets more corners than a single line.
      const weak = (strength[note] as number) < 0.3 * (strength[order[0] as number] as number);
      if (chosen.length >= most || (weak && chosen.length >= 3)) break;
      const apart = (other: number) => {
        const steps = Math.abs(other - note);
        return Math.min(steps, NOTES - steps);
      };
      if (chosen.every((other) => apart(other) >= 2)) chosen.push(note);
    }
    held = chosen;
    return chosen;
  });
}

const inOrder = (notes: readonly number[]) => [...notes].sort((a, b) => a - b);
