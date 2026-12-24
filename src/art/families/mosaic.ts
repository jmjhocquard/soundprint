import { createRandom } from '../../audio/random.ts';
import {
  area,
  cells,
  centre,
  chord,
  clip,
  inset,
  type Outline,
  rectangle,
  roundCorners,
  scaleAbout,
  triangles,
} from '../convex.ts';
import { Lines, perInk, Shapes } from '../geometry.ts';
import { frameOf, toPage } from '../local.ts';
import { clamp, type Family, lerp, reader } from '../types.ts';

interface Piece {
  outline: Outline;
  x: number;
  y: number;
  time: number;
  pitch: number;
  level: number;
}

/** One sheet cut into pieces that fit together, with real gaps between them. */
export const mosaic: Family = {
  id: 'mosaic',
  name: 'Mosaic',
  hint: 'The spectrogram cut into fitting pieces: many small ones where there is much sound.',
  forms: [
    {
      id: 'shards',
      name: 'Shards',
      hint: 'Straight cuts through the strongest moments. Loud pieces are solid, quiet ones lined.',
      marks: ['mark.size', 'mark.across', 'mark.down', 'mark.density', 'mark.opacity'],
      start: {
        params: { pieces: 46, variety: 70, gap: 7, tilt: 34, shade: 46, lines: 7, clear: 12 },
        reading: { floor: 0.1, contrast: 1.2 },
      },
    },
    {
      id: 'stones',
      name: 'Stones',
      hint: 'Rounded stones. Gravel where the sound is dense, slabs where it is not.',
      marks: ['mark.size', 'mark.turn', 'mark.across', 'mark.down', 'mark.density', 'mark.opacity'],
      start: {
        params: { pieces: 360, variety: 92, gap: 4, round: 48, fade: 34, clear: 5 },
        reading: { floor: 0.1, contrast: 1.2 },
      },
    },
    {
      id: 'facets',
      name: 'Facets',
      hint: 'A cut crystal. Lines along the edge of each facet close up where it is loud.',
      marks: ['mark.weight', 'mark.opacity', 'mark.density'],
      start: {
        params: { pieces: 90, variety: 60, gap: 5, shade: 78, lines: 6, clear: 18 },
        reading: { floor: 0.1, contrast: 1.2 },
      },
    },
  ],
  params: [
    { id: 'pieces', label: 'Pieces', min: 6, max: 900, step: 1, hint: 'How many cuts are made.' },
    {
      id: 'variety',
      label: 'Variety',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Difference in size between busy and quiet places.',
    },
    {
      id: 'gap',
      label: 'Gap',
      min: 0,
      max: 24,
      step: 0.5,
      hint: 'Bare paper between the pieces.',
      live: true,
    },
    {
      id: 'tilt',
      label: 'Tilt',
      min: 0,
      max: 70,
      step: 1,
      unit: '°',
      hint: 'How far the cuts lean, by the pitch of the moment they go through.',
      forms: ['shards'],
      vary: 0.2,
    },
    {
      id: 'round',
      label: 'Round',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Wears down the corners.',
      forms: ['stones'],
      live: true,
    },
    {
      id: 'fade',
      label: 'Fade',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Shrinks the quiet pieces.',
      forms: ['stones'],
      live: true,
    },
    {
      id: 'shade',
      label: 'Lined',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Share of the pieces that are lined instead of solid, quietest first.',
      forms: ['shards', 'facets'],
      live: true,
    },
    {
      id: 'lines',
      label: 'Line gap',
      min: 3,
      max: 24,
      step: 0.5,
      hint: 'Distance between the lines in a lined piece.',
      forms: ['shards', 'facets'],
      live: true,
    },
    {
      id: 'clear',
      label: 'Clearing',
      min: 0,
      max: 90,
      step: 1,
      unit: '%',
      hint: 'Leaves out pieces quieter than this.',
      live: true,
    },
  ],
  draw(input) {
    const { passage, box, form, ink: inkOf, dial, reading, unit } = input;
    if (passage.silent) return [];
    const get = reader(input.params);
    const frame = frameOf(box, unit);
    const { width, height } = frame;
    const variety = get('variety') / 100;
    // A piece smaller than this is dust, whatever the control says.
    const count = Math.round(Math.min(get('pieces'), (width * height) / 160));
    const grid = passage.grid(256, 48, reading, 0.006, 0.02);
    const heard = (x: number, y: number) => grid.at(frame.time(x, y), frame.pitch(x, y));
    const random = createRandom(input.seed ^ 0x3a07);
    const sheet = rectangle(0, 0, width, height);

    const measure = (outline: Outline): Piece => {
      const [x, y] = centre(outline);
      let sum = heard(x, y) * 2;
      for (let i = 0; i < outline.length; i += 2) {
        sum += heard(((outline[i] as number) + x) / 2, ((outline[i + 1] as number) + y) / 2);
      }
      const level = sum / (outline.length / 2 + 2);
      return { outline, x, y, time: clamp(frame.time(x, y)), pitch: frame.pitch(x, y), level };
    };

    const cut = (): Piece[] => {
      const moments = passage.landmarks(count).map(({ time, pitch, strength }) => {
        const [x, y] = frame.place(time, pitch);
        return { x, y, pitch, strength };
      });
      const pieces = [measure(sheet)];
      for (let tries = 0; pieces.length < count && tries < count * 2; tries++) {
        let best = 0;
        let most = -1;
        pieces.forEach((piece, i) => {
          const weight = area(piece.outline) * lerp(1, 0.04 + piece.level ** 2, variety);
          if (weight > most) [best, most] = [i, weight];
        });
        const piece = pieces[best] as Piece;
        // Through its strongest moment, or through its loudest corner when it has none.
        let [px, py, tone, strength] = [piece.x, piece.y, piece.pitch, -1];
        for (const moment of moments) {
          if (moment.strength <= strength || !within(piece.outline, moment.x, moment.y)) continue;
          [px, py, tone, strength] = [moment.x, moment.y, moment.pitch, moment.strength];
        }
        if (strength < 0) {
          let loudest = -1;
          for (let i = 0; i < piece.outline.length; i += 2) {
            const x = lerp(piece.x, piece.outline[i] as number, 0.4);
            const y = lerp(piece.y, piece.outline[i + 1] as number, 0.4);
            const level = heard(x, y);
            if (level > loudest) [px, py, tone, loudest] = [x, y, frame.pitch(x, y), level];
          }
        }
        // Not so near an edge that a sliver comes off.
        px = lerp(px, piece.x, 0.45);
        py = lerp(py, piece.y, 0.45);
        const lean = (get('tilt') / 180) * Math.PI * (0.35 + tone) * (tries % 2 ? -1 : 1);
        const angle = axisOf(piece.outline, piece.x, piece.y) + lean;
        const [nx, ny] = [Math.cos(angle), Math.sin(angle)];
        const halves = [
          clip(piece.outline, px, py, nx, ny),
          clip(piece.outline, px, py, -nx, -ny),
        ].filter((half) => half.length);
        pieces.splice(best, 1, ...halves.map(measure));
      }
      return pieces;
    };

    /** Points that crowd where it is loud, then settle a little apart (Lloyd, 1982). */
    const scatter = (total: number, passes: number): [number, number][] => {
      let points: [number, number][] = [];
      for (let tries = 0; points.length < total && tries < total * 60; tries++) {
        const [x, y] = [random() * width, random() * height];
        if (random() > lerp(1, 0.004 + heard(x, y) ** 3, variety)) continue;
        points.push([x, y]);
      }
      for (let pass = 0; pass < passes; pass++) {
        points = cells(points, sheet).map((cell, i) =>
          cell.length ? centre(cell) : (points[i] as [number, number]),
        );
      }
      return points;
    };

    let pieces: Piece[];
    if (form === 'shards') pieces = cut();
    else if (form === 'stones') {
      pieces = cells(scatter(count, 2), sheet)
        .filter(({ length }) => length)
        .map(measure);
    } else {
      const inner = scatter(count, 1);
      const rim: [number, number][] = [];
      const step = Math.sqrt((width * height) / count) * 1.6;
      const [across, down] = [Math.ceil(width / step), Math.ceil(height / step)];
      for (let i = 0; i < across; i++) {
        rim.push([(i / across) * width, 0], [((i + 1) / across) * width, height]);
      }
      for (let i = 0; i < down; i++) {
        rim.push([0, ((i + 1) / down) * height], [width, (i / down) * height]);
      }
      const points = [...rim, ...inner];
      pieces = triangles(points).map((ids) => measure(ids.flatMap((id) => points[id] ?? [])));
    }

    const ranks = pieces.map(({ level }) => level).sort((a, b) => a - b);
    const solid = perInk(() => new Shapes());
    const lined = perInk(() => new Lines());
    for (const piece of pieces) {
      const { time, pitch, level, x, y } = piece;
      if (level <= 0 || level < dial('clear', time) / 100) continue;
      let outline = inset(piece.outline, dial('gap', time) / 2);
      if (!outline.length || area(outline) < 3) continue;
      const ink = inkOf({ time, pitch, level });
      if (form === 'stones') {
        const scale = 1 - (dial('fade', time) / 100) * (1 - level) ** 1.3;
        if (scale < 0.04) continue;
        outline = roundCorners(scaleAbout(outline, x, y, scale), dial('round', time) / 100);
        solid.of(ink).add(time, outline);
        continue;
      }
      const rank = ranks.findIndex((other) => other >= level) / ranks.length;
      if (rank >= dial('shade', time) / 100) {
        solid.of(ink).add(time, outline);
        continue;
      }
      // The lines close up from the quietest lined piece to the loudest.
      const gap = Math.max(2.2, dial('lines', time) * (1.9 - 1.5 * level));
      hatch(lined.of(ink), outline, gap, Math.min(gap * 0.45, 0.7 + 1.6 * level), time);
    }
    return toPage([...lined.layers(), ...solid.layers()], box, unit);
  },
};

function within(outline: Outline, x: number, y: number): boolean {
  let side = 0;
  for (let i = 0; i < outline.length; i += 2) {
    const [ax, ay] = [outline[i] as number, outline[i + 1] as number];
    const bx = outline[(i + 2) % outline.length] as number;
    const by = outline[(i + 3) % outline.length] as number;
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (cross === 0) continue;
    if (side && Math.sign(cross) !== side) return false;
    side = Math.sign(cross);
  }
  return true;
}

/** The direction in which an outline is longest. A cut across it leaves two good halves. */
function axisOf(outline: Outline, x: number, y: number): number {
  let [xx, yy, xy] = [0, 0, 0];
  for (let i = 0; i < outline.length; i += 2) {
    const [dx, dy] = [(outline[i] as number) - x, (outline[i + 1] as number) - y];
    xx += dx * dx;
    yy += dy * dy;
    xy += dx * dy;
  }
  return Math.atan2(2 * xy, xx - yy) / 2;
}

/** Fills an outline with lines along its longest side. */
function hatch(lines: Lines, outline: Outline, gap: number, weight: number, time: number): void {
  let [dx, dy, ax, ay, longest] = [1, 0, 0, 0, 0];
  for (let i = 0; i < outline.length; i += 2) {
    const x = (outline[(i + 2) % outline.length] as number) - (outline[i] as number);
    const y = (outline[(i + 3) % outline.length] as number) - (outline[i + 1] as number);
    const long = Math.hypot(x, y);
    if (long <= longest) continue;
    [dx, dy, longest] = [x / long, y / long, long];
    [ax, ay] = [outline[i] as number, outline[i + 1] as number];
  }
  let reach = 0;
  let turn = 1;
  for (let i = 0; i < outline.length; i += 2) {
    const off = -((outline[i] as number) - ax) * dy + ((outline[i + 1] as number) - ay) * dx;
    if (Math.abs(off) > reach) [reach, turn] = [Math.abs(off), Math.sign(off)];
  }
  // A sliver with a line or two in it looks like a mistake.
  if (reach < gap * 2) return;
  // The first line lies inside by half its weight, so the piece keeps its size.
  for (let off = weight / 2; off < reach; off += gap) {
    const [px, py] = [ax - dy * off * turn, ay + dx * off * turn];
    const run = chord(outline, px, py, dx, dy);
    if (!run || run[1] - run[0] < weight * 1.5) continue;
    lines.begin(weight, time);
    lines.to(px + dx * (run[0] + weight / 2), py + dy * (run[0] + weight / 2));
    lines.to(px + dx * (run[1] - weight / 2), py + dy * (run[1] - weight / 2));
  }
}
