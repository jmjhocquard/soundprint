import { cutsOf, meanOf } from '../cuts.ts';
import { between, FEATURES } from '../features.ts';
import { perInk, Shapes } from '../geometry.ts';
import { loudParts } from '../levels.ts';
import { type Frame, frameOf, spreadPitch, toPage } from '../local.ts';
import type { Landmark, Passage } from '../passage.ts';
import { clipToBox, cutAway, type Outline } from '../polygon.ts';
import { type ArtInput, clamp, type Family, lerp, reader } from '../types.ts';

/** Hard edges only, and one simple figure per sheet that the sound disturbs. */
export const optic: Family = {
  id: 'optic',
  name: 'Optic',
  hint: 'One strict figure in ink and paper, disturbed by the sound.',
  forms: [
    {
      id: 'beat',
      name: 'Interference',
      hint: 'Rings spread from the lowest and the highest strong moment of each section, wide for low notes and narrow for high ones. Where rings meet they cancel out.',
      moves: 'levels',
      marks: ['mark.opacity'],
      start: {
        params: { across: 11, sources: 2, contrast: 60, weight: 52 },
        reading: { floor: 0.1, contrast: 1 },
      },
    },
    {
      id: 'nest',
      name: 'Tunnel',
      hint: 'The whole piece from the edge inwards. Each frame is a moment, heavy when it is loud, and leans to its strongest note as on a clock.',
      moves: 'levels',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { across: 16, depth: 100, twist: 0, contrast: 62, weight: 78 },
        reading: { floor: 0.05, contrast: 1.2 },
      },
    },
    {
      id: 'shift',
      name: 'Shift',
      hint: 'One figure cut where strong moments are. Bright parts slide one way and dull ones the other, and quiet parts are lined.',
      marks: ['mark.density', 'mark.opacity'],
      start: {
        params: { across: 13, corners: 9, slide: 70, lined: 45, contrast: 60, weight: 58 },
        reading: { floor: 0.05, contrast: 1 },
      },
    },
  ],
  params: [
    {
      id: 'across',
      label: 'Density',
      min: 3,
      max: 80,
      step: 1,
      hint: 'Rings on the short side of the sheet, or how many moments the piece is told in.',
    },
    {
      id: 'sources',
      label: 'Sources',
      min: 1,
      max: 5,
      step: 1,
      hint: 'How many moments of each section send out rings.',
      forms: ['beat'],
      vary: 0,
    },
    {
      id: 'depth',
      label: 'Lean',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far the frames move aside.',
      forms: ['nest'],
      live: true,
    },
    {
      id: 'twist',
      label: 'Twist',
      min: -90,
      max: 90,
      step: 1,
      unit: '°',
      hint: 'Turns the frames on their way in, most where it is loud.',
      forms: ['nest'],
      live: true,
    },
    {
      id: 'corners',
      label: 'Corners',
      min: 3,
      max: 9,
      step: 1,
      hint: 'Corners of the figure. The most is a circle.',
      forms: ['shift'],
      vary: 0.3,
    },
    {
      id: 'slide',
      label: 'Slide',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far the parts leave their place.',
      forms: ['shift'],
      live: true,
    },
    {
      id: 'lined',
      label: 'Lined',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Share of the parts that are lined instead of solid, quietest first.',
      forms: ['shift'],
    },
    {
      id: 'contrast',
      label: 'Range',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much thinner lines are where it is quiet.',
      live: true,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 10,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Ink against paper.',
      vary: 0.05,
      live: true,
    },
  ],
  draw(input) {
    if (input.passage.silent) return [];
    const frame = frameOf(input.box, input.unit);
    const draw = { beat: drawRings, nest: drawTunnel, shift: drawSlices }[input.form] ?? drawRings;
    return toPage(draw(input, frame), input.box, input.unit, frame);
  },
};

/** How much of its room a line takes at a moment. */
const filled = ({ dial }: ArtInput, time: number, level: number) =>
  (dial('weight', time) / 100) * lerp(1 - dial('contrast', time) / 100, 1, level);

function circle(cx: number, cy: number, radius: number): Outline {
  // A straight piece misses the curve by an eighth of a unit at most.
  const steps = Math.max(12, Math.ceil(Math.PI / Math.acos(1 - 0.125 / Math.max(0.5, radius))));
  const out: Outline = [];
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    out.push(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  }
  return out;
}

/** The strong moments of a part that lie furthest apart in pitch, lowest first and highest next. */
function sourcesOf(moments: readonly Landmark[], count: number): Landmark[] {
  const strong = [...moments].sort((a, b) => b.strength - a.strength).slice(0, count * 4);
  strong.sort((a, b) => a.pitch - b.pitch || a.time - b.time);
  const found: Landmark[] = [];
  while (found.length < count && strong.length) {
    found.push((found.length % 2 ? strong.pop() : strong.shift()) as Landmark);
  }
  return found;
}

/**
 * Every ring is the hole of the next, and rings of all sources of a section
 * share one path. The even-odd rule then leaves paper where two of them meet.
 */
function drawRings(input: ArtInput, frame: Frame) {
  const { passage, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const sections = passage.sections();
  const loud = between(loudParts(passage, 256, reading));
  const steady = between(loudParts(passage.whole, 256, reading));
  const all = passage.whole.landmarks(160);
  const spread = spreadPitch(all);
  // A section takes its ink from how bright it is next to the others.
  const bright = FEATURES.brightness.read(passage);
  const means = sections.slice(1).map((to, i) => meanOf(bright, sections[i] as number, to));
  const [dull, clear] = [Math.min(...means), Math.max(...means)];
  const tones = means.map((mean) => (clear - dull > 0.05 ? (mean - dull) / (clear - dull) : mean));
  const base = frame.short / Math.min(get('across'), frame.short / 9);
  const shapes = perInk(() => new Shapes());
  for (let s = 1; s < sections.length; s++) {
    const [from, to] = [sections[s - 1] as number, sections[s] as number];
    const time = (from + to) / 2;
    const [start, end] = [from * frame.long, to * frame.long];
    const strip = frame.tall
      ? { x: 0, y: start, width: frame.width, height: end - start }
      : { x: start, y: 0, width: end - start, height: frame.height };
    const inside = all.filter((moment) => moment.time >= from && moment.time <= to);
    const sources = sourcesOf(inside.length ? inside : all, Math.round(get('sources')));
    const level = meanOf(steady, from, to);
    const pitch = tones[s - 1] as number;
    const collector = shapes.of(inkOf({ time, pitch, level }));
    for (const source of sources) {
      const tone = spread(source.pitch);
      const [x, y] = frame.place(source.time, lerp(0.08, 0.92, tone));
      // A low note has a long wave.
      const step = base * lerp(1.3, 0.72, tone);
      const reach = Math.hypot(
        Math.max(x - strip.x, strip.x + strip.width - x),
        Math.max(y - strip.y, strip.y + strip.height - y),
      );
      for (let i = 0; i * step < reach; i++) {
        // The rings tell the section from its start, on their way out.
        const at = lerp(from, to, Math.min(1, (i * step) / reach));
        const thick = step * clamp(filled(input, at, loud(at)), 0.04, 0.96);
        const outer = clipToBox(circle(x, y, (i + 0.5) * step + thick / 2), strip);
        const inner = clipToBox(circle(x, y, (i + 0.5) * step - thick / 2), strip);
        if (outer.length < 6) continue;
        collector.add(at, outer);
        collector.add(at, inner);
      }
    }
  }
  return shapes.layers({ compound: true });
}

/** The strongest note around each of `count` moments, as a direction on a clock with C at the top. */
function notesOf(passage: Passage, cuts: readonly number[]): [number, number][] {
  const { chroma } = passage.map;
  const parts = 256;
  const notes = Array.from({ length: 12 }, (_, k) =>
    between(
      passage.track(
        Float32Array.from({ length: chroma.length / 12 }, (_, i) => chroma[i * 12 + k] as number),
        parts,
      ),
    ),
  );
  return cuts.slice(1).map((to, i) => {
    let [best, most] = [0, 0];
    notes.forEach((note, k) => {
      const value = meanOf(note, cuts[i] as number, to);
      if (value > most * 1.0001) [best, most] = [k, value];
    });
    const angle = (best / 12) * Math.PI * 2;
    return most > 0 ? [Math.sin(angle), -Math.cos(angle)] : [0, 0];
  });
}

function drawTunnel(input: ArtInput, frame: Frame) {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const { width, height } = frame;
  const cuts = cutsOf(passage, Math.round(Math.min(get('across'), frame.short / 7)));
  const loud = between(loudParts(passage, 256, reading));
  const notes = notesOf(passage, cuts);
  const bright = FEATURES.brightness.read(passage);
  const shapes = perInk(() => new Shapes());
  // The last frame leaves an opening, so that the way in never quite ends.
  const last = 0.06;
  let [cx, cy, turn] = [width / 2, height / 2, 0];
  let size = 1;

  /** A frame in the proportions of the sheet. */
  const outline = (scale: number, angle: number): Outline => {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [w, h] = [(width * scale) / 2, (height * scale) / 2];
    return [
      ...[cx - w * cos + h * sin, cy - w * sin - h * cos],
      ...[cx + w * cos + h * sin, cy + w * sin - h * cos],
      ...[cx + w * cos - h * sin, cy + w * sin + h * cos],
      ...[cx - w * cos - h * sin, cy - w * sin + h * cos],
    ];
  };
  // A turned frame must be a little smaller to stay inside the one around it.
  const shrink = (angle: number) => {
    const [cos, sin] = [Math.cos(angle), Math.abs(Math.sin(angle))];
    return Math.min(width / (width * cos + height * sin), height / (width * sin + height * cos));
  };

  /** Moves the middle along the sides of the frame, not of the sheet, or a turned one would let it out. */
  const move = (x: number, y: number) => {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    cx += x * width * cos - y * height * sin;
    cy += x * width * sin + y * height * cos;
  };

  for (let i = 1; i < cuts.length; i++) {
    const [from, to] = [cuts[i - 1] as number, cuts[i] as number];
    const time = (from + to) / 2;
    const level = meanOf(loud, from, to);
    // Long moments make broad frames. Turning takes room too, so what is left is shared anew each time.
    const end = last * Math.min(1, size);
    const next = end + ((size - end) * (1 - to)) / (1 - from);
    const inner = size - (size - next) * clamp(filled(input, time, level), 0.02, 0.98);
    const collector = shapes.of(inkOf({ time, pitch: meanOf(bright, from, to), level }));
    collector.add(time, outline(size, turn));
    const [nx, ny] = notes[i - 1] as [number, number];
    const lean = dial('depth', time) / 100;
    // The opening leans inside its frame, so one side of the frame is heavier than the other.
    const slack = ((size - inner) / 2) * lean * 0.86;
    move(nx * slack, ny * slack);
    collector.add(time, outline(inner, turn));
    // The paper between two frames is the room for turning.
    const swing = ((dial('twist', time) * Math.PI) / 180) * (to - from) * 2 * level;
    size = Math.min(next, inner * 0.998 * shrink(swing));
    const room = Math.max(0, ((inner * shrink(swing) - size) / 2) * lean * 0.86);
    move(nx * room, ny * room);
    turn += swing;
    if (size < 0.004) break;
  }
  return shapes.layers({ compound: true });
}

function drawSlices(input: ArtInput, frame: Frame) {
  const { passage, dial, ink: inkOf, reading } = input;
  const get = reader(input.params);
  const count = Math.round(Math.min(get('across'), frame.short / 8));
  const corners = Math.round(get('corners'));
  const loud = between(loudParts(passage, 256, reading));
  const bright = FEATURES.brightness.read(passage);
  // The figure stands with a corner to the start. x is where the parts slide, y the way of the music.
  const shape: Outline = [];
  if (corners >= 9) shape.push(...circle(0, 0, frame.short / 2));
  else {
    for (let i = 0; i < corners; i++) {
      const angle = -Math.PI / 2 + (i / corners) * Math.PI * 2;
      shape.push(Math.cos(angle), Math.sin(angle));
    }
  }
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < shape.length; i += 2) {
    const [x, y] = [shape[i] as number, shape[i + 1] as number];
    [left, right] = [Math.min(left, x), Math.max(right, x)];
    [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
  }
  const long = Math.min(frame.long, frame.short * 1.18);
  const grow = Math.min((frame.short * 0.77) / (right - left), long / (bottom - top));
  const tall = (bottom - top) * grow;
  const figure = shape.map((value, i) =>
    i % 2 ? (value - top) * grow : (value - (left + right) / 2) * grow,
  );
  // On a very long sheet the figure is drawn out along the music.
  const stretch = Math.max(1, (0.62 * frame.long) / tall);

  const cuts = cutsOf(passage, count);
  const parts = cuts.slice(1).map((to, i) => {
    const from = cuts[i] as number;
    return { from, to, level: meanOf(loud, from, to), tone: meanOf(bright, from, to) };
  });
  const middle = [...parts].sort((a, b) => a.tone - b.tone)[parts.length >> 1]?.tone ?? 0.5;
  const reach = Math.max(0.15, ...parts.map(({ tone }) => Math.abs(tone - middle)));
  const ranks = parts.map(({ level }) => level).sort((a, b) => a - b);
  const start = (frame.long - tall * stretch) / 2;
  const shapes = perInk(() => new Shapes());
  for (const { from, to, level, tone } of parts) {
    const time = (from + to) / 2;
    let piece = cutAway(figure, 0, -1, -from * tall);
    piece = cutAway(piece, 0, 1, to * tall);
    if (piece.length < 6) continue;
    let half = 0;
    for (let i = 0; i < piece.length; i += 2) half = Math.max(half, Math.abs(piece[i] as number));
    const free = frame.short / 2 - half;
    const slide = clamp(
      ((tone - middle) / reach) * (dial('slide', time) / 100) * frame.short * 0.42,
      -free,
      free,
    );
    const place = (outline: Outline): Outline => {
      const out: Outline = [];
      for (let i = 0; i < outline.length; i += 2) {
        const off = frame.short / 2 + (outline[i] as number) + slide;
        const along = start + (outline[i + 1] as number) * stretch;
        out.push(...(frame.tall ? [off, along] : [along, frame.height - off]));
      }
      return out;
    };
    const collector = shapes.of(inkOf({ time, pitch: tone, level }));
    const rank = ranks.findIndex((other) => other >= level) / ranks.length;
    if (rank >= get('lined') / 100) {
      collector.add(time, place(piece));
      continue;
    }
    // Lines along the slide, as many as fit, so that a part ends in ink on both sides.
    const lines = Math.max(2, Math.round(((to - from) * tall * stretch) / 15));
    const step = ((to - from) * tall) / (lines - 0.5);
    for (let i = 0; i < lines; i++) {
      const thick = step * clamp(filled(input, time, level), 0.06, 0.92);
      const at = from * tall + i * step;
      const line = cutAway(cutAway(piece, 0, -1, -at), 0, 1, Math.min(at + thick, to * tall));
      if (line.length >= 6) collector.add(time, place(line));
    }
  }
  return shapes.layers();
}
