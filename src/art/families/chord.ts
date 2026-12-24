import { perInk, Shapes } from '../geometry.ts';
import { loudParts } from '../levels.ts';
import { type Passage, smooth } from '../passage.ts';
import { type Family, lerp, reader } from '../types.ts';

const TAU = Math.PI * 2;
const NOTES = 12;

/** Harmony as figures between the twelve notes. */
export const chord: Family = {
  id: 'chord',
  name: 'Harmony',
  hint: 'The twelve notes stand like the hours of a clock. The strongest ones of each moment are joined.',
  forms: [
    {
      id: 'nest',
      name: 'Nest',
      hint: 'One figure per moment, growing from the middle to the rim as time goes on.',
      marks: ['mark.opacity'],
      start: {
        params: { moments: 28, notes: 3, weight: 74, soften: 25, frame: 100, turn: 0, hole: 10 },
        reading: { floor: 0, contrast: 1 },
      },
    },
    {
      id: 'signs',
      name: 'Signs',
      hint: 'One solid figure per moment, read like a page. Loud moments are large.',
      marks: ['mark.size', 'mark.turn', 'mark.density', 'mark.opacity'],
      start: {
        params: { moments: 40, notes: 3, weight: 100, soften: 0, frame: 0, turn: 0 },
        reading: { floor: 0, contrast: 0.7 },
      },
    },
  ],
  params: [
    { id: 'moments', label: 'Moments', min: 8, max: 160, step: 1, hint: 'How many figures.' },
    { id: 'notes', label: 'Notes', min: 3, max: 6, step: 1, hint: 'Corners of each figure.' },
    {
      id: 'weight',
      label: 'Weight',
      min: 4,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Heaviest line of the nest, or largest sign, as a share of its room.',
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
      max: 70,
      step: 1,
      unit: '%',
      hint: 'Open space in the middle.',
      forms: ['nest'],
    },
  ],
  draw(input) {
    const { passage, box, form, ink: inkOf, dial, reading } = input;
    if (passage.silent) return [];
    const get = reader(input.params);
    const moments = Math.round(get('moments'));
    const tracks = notesOf(passage, moments, get('soften') / 100);
    const loud = loudParts(passage, moments, reading);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    const round = Math.min(box.width, box.height) / 2;
    const frame = get('frame') / 100;
    // Where each note stands: on the circle, or straight on from it at the edge of the frame.
    const stand = (note: number, time: number): [number, number] => {
      const angle = -Math.PI / 2 + (dial('turn', time) / 360 + note / NOTES) * TAU;
      const [x, y] = [Math.cos(angle), Math.sin(angle)];
      const edge = Math.min(
        box.width / 2 / Math.max(1e-9, Math.abs(x)),
        box.height / 2 / Math.max(1e-9, Math.abs(y)),
      );
      const r = lerp(round, edge, frame);
      return [x * r, y * r];
    };
    const shapes = perInk(() => new Shapes());
    const signs = form === 'signs';
    const hole = signs ? 0 : get('hole') / 100;
    // As many columns as keep the places closest to square.
    const columns = Math.max(1, Math.round(Math.sqrt((moments * box.width) / box.height)));
    const rows = Math.ceil(moments / columns);
    let held: number[] = [];
    for (let m = 0; m < moments; m++) {
      const time = (m + 0.5) / moments;
      // A note that is already part of the figure stays until another is clearly stronger.
      const strength = tracks.map(
        (track, note) => (track[m] as number) * (held.includes(note) ? 1.35 : 1),
      );
      const top = strongest(strength, Math.round(get('notes')));
      if (top.length < 3) continue;
      held = [...top];
      // In order round the circle.
      top.sort((a, b) => a - b);
      if (signs) {
        const [w, h] = [box.width / columns, box.height / rows];
        const size = Math.sqrt(loud[m] as number) * (dial('weight', time) / 100);
        const x = box.x + ((m % columns) + 0.5) * w;
        const y = box.y + (Math.floor(m / columns) + 0.5) * h;
        // The circle of notes shrinks with its place, but stays round.
        const [sx, sy] = [
          lerp(Math.min(w, h) / (2 * round), w / box.width, frame) * size,
          lerp(Math.min(w, h) / (2 * round), h / box.height, frame) * size,
        ];
        const root = strongest(strength, 1)[0] as number;
        shapes.of(inkOf({ time, pitch: root / NOTES, level: loud[m] as number })).add(
          time,
          top.flatMap((note) => {
            const [px, py] = stand(note, time);
            return [x + px * sx, y + py * sy];
          }),
        );
        continue;
      }
      const outer = lerp(hole, 1, (m + 1) / moments);
      const step = (1 - hole) / moments;
      const width = step * (dial('weight', time) / 100) * (0.15 + 0.85 * (loud[m] as number));
      const inner = Math.max(0, outer - width);
      top.forEach((note, i) => {
        const [ax, ay] = stand(note, time);
        const [bx, by] = stand(top[(i + 1) % top.length] as number, time);
        const ink = inkOf({ time, pitch: note / NOTES, level: loud[m] as number });
        shapes
          .of(ink)
          .add(time, [
            cx + ax * outer,
            cy + ay * outer,
            cx + bx * outer,
            cy + by * outer,
            cx + bx * inner,
            cy + by * inner,
            cx + ax * inner,
            cy + ay * inner,
          ]);
      });
    }
    return shapes.layers();
  },
};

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

/** The notes that stand out, strongest first. */
function strongest(strength: readonly number[], count: number): number[] {
  return strength
    .map((_, note) => note)
    .filter((note) => (strength[note] as number) > 1e-6)
    .sort((a, b) => (strength[b] as number) - (strength[a] as number) || a - b)
    .slice(0, count);
}
