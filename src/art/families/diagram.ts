import { FEATURES, type FeatureId } from '../features.ts';
import { Dots, perInk, Shapes } from '../geometry.ts';
import { loudParts, shaped } from '../levels.ts';
import { type Passage, smooth } from '../passage.ts';
import { clipToBox, sector } from '../polygon.ts';
import { clamp, type Family, lerp, reader } from '../types.ts';

const NOTES = 12;
/** Steps in which cuts are looked for. */
const STEPS = 192;

/** What a block can show. The order is also the order inside a block. */
const TRACKS = ['loudness', 'attacks', 'notes', 'change', 'brightness', 'width'] as const;
type Track = (typeof TRACKS)[number];

interface Stretch {
  from: number;
  to: number;
}

/** The sound cut into stretches, each told by what stands out in it. */
export const diagram: Family = {
  id: 'diagram',
  name: 'Montage',
  hint: 'The sound is cut where it changes most. Each stretch shows what stands out in it: loudness, attacks, notes, change, brightness or stereo.',
  forms: [
    {
      id: 'montage',
      name: 'Montage',
      hint: 'One block per stretch: as long as it lasts, as broad as it is loud, further over the brighter it is.',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { cuts: 8, tracks: 2, broad: 80, shift: 100, gap: 10, fill: 78, detail: 14 },
        reading: { floor: 0.05, contrast: 1 },
      },
    },
  ],
  params: [
    { id: 'cuts', label: 'Stretches', min: 3, max: 24, step: 1, hint: 'How many parts.' },
    {
      id: 'tracks',
      label: 'Tracks',
      min: 1,
      max: 4,
      step: 1,
      hint: 'How many measurements stand side by side in a block.',
      vary: 0.3,
    },
    {
      id: 'broad',
      label: 'Relief',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much narrower a quiet stretch is than a loud one.',
      live: true,
    },
    {
      id: 'shift',
      label: 'Shift',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How far brightness moves a block across the sheet.',
      live: true,
    },
    {
      id: 'gap',
      label: 'Paper',
      min: 4,
      max: 60,
      step: 1,
      unit: '%',
      hint: 'Paper between the blocks.',
    },
    {
      id: 'fill',
      label: 'Fill',
      min: 35,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How heavy the marks inside a block are.',
      live: true,
    },
    {
      id: 'detail',
      label: 'Detail',
      min: 4,
      max: 60,
      step: 1,
      hint: 'Marks in a block of middling length.',
    },
  ],
  draw(input) {
    const { passage, box, ink: inkOf, dial, reading, unit } = input;
    if (passage.silent) return [];
    const get = reader(input.params);
    // Time runs down the sheet, so that bars lie. Upright they would look like a chart.
    const down = box.height * 2 >= box.width;
    const long = down ? box.height : box.width;
    const across = down ? box.width : box.height;

    const read = Object.fromEntries(
      (['loudness', 'change', 'brightness', 'width', 'balance', 'attacks'] as const).map((id) => [
        id,
        FEATURES[id].read(passage),
      ]),
    ) as Record<FeatureId, (time: number) => number>;
    const notes = notesOf(passage);
    const spread = (time: number) => {
      const own = notes.map((track) => track[Math.min(STEPS - 1, Math.floor(time * STEPS))] ?? 0);
      const sum = own.reduce((a, b) => a + b, 0);
      // One clear note is 1, all twelve alike is 0.
      return sum > 0 ? clamp((Math.max(...own) / sum - 1 / NOTES) * 2.4) : 0;
    };
    const value: Record<Track, (time: number) => number> = {
      loudness: read.loudness,
      attacks: read.attacks,
      notes: spread,
      change: read.change,
      brightness: read.brightness,
      width: read.width,
    };
    const measured = TRACKS.map((id) =>
      Float32Array.from({ length: STEPS }, (_, i) => value[id]((i + 0.5) / STEPS)),
    );
    const stretches = cutUp(measured, Math.round(get('cuts')));
    const chosen = standOut(measured, stretches, Math.round(get('tracks')));

    const shapes = perInk(() => new Shapes());
    const dots = perInk(() => new Dots());
    const mean = (track: number, { from, to }: Stretch) => {
      let sum = 0;
      for (let i = from; i < to; i++) sum += (measured[track] as Float32Array)[i] as number;
      return sum / (to - from);
    };
    const levels = stretches.map((s) => shaped(mean(0, s), reading));
    const loudest = Math.max(...levels, 1e-6);
    const paper = (get('gap') / 100) * (long / stretches.length);
    const room = long - paper * (stretches.length - 1);
    const [darkest, brightest] = [
      Math.min(...stretches.map((s) => mean(4, s))),
      Math.max(...stretches.map((s) => mean(4, s))),
    ];

    stretches.forEach((stretch, index) => {
      const [t0, t1] = [stretch.from / STEPS, stretch.to / STEPS];
      const middle = (t0 + t1) / 2;
      const level = (levels[index] as number) / loudest;
      if (level <= 0.01) return;
      const length = (t1 - t0) * room;
      const start = t0 * room + index * paper;
      const breadth = across * lerp(1, 0.12 + 0.88 * level, dial('broad', middle) / 100);
      const bright = (mean(4, stretch) - darkest) / Math.max(0.05, brightest - darkest);
      const over = lerp(0.5, bright, dial('shift', middle) / 100);
      const side = (across - breadth) * over;

      const tracks = chosen[index] as { track: number; weight: number }[];
      const seam = tracks.length > 1 ? Math.min(paper, breadth * 0.04) : 0;
      const weights = tracks.reduce((sum, { weight }) => sum + weight, 0);
      let from = side;
      for (const { track, weight } of tracks) {
        const wide = ((breadth - seam * (tracks.length - 1)) * weight) / weights;
        const [a, b] = [from, from + wide];
        from = b + seam;
        /** From inside the block, both 0 to 1, to the sheet. */
        const at = (u: number, v: number): [number, number] => {
          const [along, over] = [start + u * length, a + v * (b - a)];
          return down ? [box.x + over, box.y + along] : [box.x + along, box.y + over];
        };
        const time = (u: number) => clamp(lerp(t0, t1, u));
        const block = (u: number, v: number, u1: number, v1: number, pitch: number, l: number) => {
          if ((u1 - u) * length < 0.3 * unit || (v1 - v) * (b - a) < 0.3 * unit) return;
          const t = time((u + u1) / 2);
          shapes
            .of(inkOf({ time: t, pitch, level: l }))
            .add(t, [...at(u, v), ...at(u1, v), ...at(u1, v1), ...at(u, v1)]);
        };
        const steps = Math.max(
          2,
          Math.round(get('detail') * Math.sqrt((t1 - t0) * stretches.length)),
        );
        const fill = (u: number) => dial('fill', time(u)) / 100;
        const tone = (u: number) => read.brightness(time(u));
        draw(TRACKS[track] as Track);

        function draw(id: Track): void {
          if (id === 'loudness') {
            // One solid silhouette, cut in pieces that touch.
            const loud = smooth(loudParts(passage, STEPS, reading), STEPS, 1, 1);
            const parts = steps * 3;
            const high = (u: number) =>
              0.08 + 0.92 * (loud[Math.min(STEPS - 1, Math.floor(time(u) * STEPS))] as number);
            for (let i = 0; i < parts; i++) {
              const h = high((i + 0.5) / parts);
              const hair = (0.3 * unit) / length;
              block(i / parts, 0, Math.min(1, (i + 1) / parts + hair), h, bright, level);
            }
          } else if (id === 'change') {
            for (let i = 0; i < steps; i++) {
              const u = (i + 0.5) / steps;
              const w = ((0.1 + 0.9 * read.change(time(u))) * fill(u)) / steps / 2;
              block(u - w, 0, u + w, 1, tone(u), read.change(time(u)));
            }
          } else if (id === 'brightness') {
            for (let i = 0; i < steps; i++) {
              const u = (i + 0.5) / steps;
              const w = fill(u) / steps / 2;
              // Every bar crosses the whole block. The break in it is where the brightness is.
              const h = lerp(0.1, 0.9, 1 - tone(u));
              const half = 0.045;
              block(u - w, 0, u + w, h - half, bright, level);
              block(u - w, h + half, u + w, 1, bright, level);
            }
          } else if (id === 'notes') {
            for (let n = 0; n < NOTES; n++) {
              const track = notes[n] as Float32Array;
              let sum = 0;
              for (let i = stretch.from; i < stretch.to; i++) sum += track[i] as number;
              const strong = clamp((sum / (stretch.to - stretch.from)) * 5);
              const half = (strong * fill(0.5)) / NOTES / 2;
              const v = (n + 0.5) / NOTES;
              const pieces = Math.max(1, Math.round(steps / 4));
              for (let i = 0; i < pieces; i++) {
                const hair = i + 1 < pieces ? (0.3 * unit) / length : 0;
                block(i / pieces, v - half, (i + 1) / pieces + hair, v + half, n / NOTES, strong);
              }
            }
          } else if (id === 'attacks') {
            const hits = passage
              .landmarks(400)
              .filter(({ time: t }) => t >= t0 && t < t1)
              .sort((p, q) => q.strength - p.strength)
              .slice(0, Math.max(2, Math.round(steps / 2)));
            const placed: [number, number, number][] = [];
            for (const { time: t, pitch, strength } of hits) {
              const u = (t - t0) / (t1 - t0);
              const [x, y] = [u * length, pitch * (b - a)];
              let r = Math.min(length, b - a) * 0.5 * (0.25 + 0.75 * strength);
              r = Math.min(r, x, length - x, y, b - a - y);
              for (const [ox, oy, or] of placed) r = Math.min(r, Math.hypot(ox - x, oy - y) - or);
              if (r < 1.5 * unit) continue;
              placed.push([x, y, r]);
              const [px, py] = at(u, pitch);
              dots
                .of(inkOf({ time: clamp(t), pitch, level: strength }))
                .add(clamp(t), px, py, r * lerp(0.5, 1, fill(u)));
            }
          } else {
            // Two half discs, one per speaker, pushed apart by the width of the sound.
            const width = mean(5, stretch);
            const balance = read.balance(middle);
            const r = Math.min(length / 2, (b - a) / 2 / (1 + 0.6 * width));
            const apart = width * 0.6 * r;
            for (const which of [-1, 1]) {
              const own =
                r * Math.sqrt(clamp(which < 0 ? 2 - 2 * balance : 2 * balance)) * fill(0.5);
              if (own < unit) continue;
              const [cx, cy] = at(0.5, 0.5);
              const [ox, oy] = down ? [which * apart, 0] : [0, which * apart];
              const turn = (down ? 0 : Math.PI / 2) + (which < 0 ? Math.PI / 2 : -Math.PI / 2);
              shapes
                .of(inkOf({ time: middle, pitch: tone(0.5), level }))
                .add(
                  middle,
                  clipToBox(
                    sector(cx + ox, cy + oy, 0, own, turn, turn + Math.PI, 0.1 * unit),
                    box,
                  ),
                );
            }
          }
        }
      }
    });
    return [...shapes.layers(), ...dots.layers()];
  },
};

/** How strongly each of the twelve notes sounds, in STEPS parts. */
function notesOf(passage: Passage): Float32Array[] {
  const { chroma } = passage.map;
  return Array.from({ length: NOTES }, (_, note) => {
    const source = Float32Array.from(
      { length: chroma.length / NOTES },
      (_, c) => chroma[c * NOTES + note] as number,
    );
    return smooth(passage.track(source, STEPS), STEPS, 1, 1);
  });
}

/**
 * Cuts where the parts on both sides differ most, one cut after the other, as
 * a regression tree does (Breiman and others, 1984).
 */
function cutUp(measured: readonly Float32Array[], count: number): Stretch[] {
  const sums = measured.map((track) => {
    const sum = new Float64Array(STEPS + 1);
    for (let i = 0; i < STEPS; i++) sum[i + 1] = (sum[i] as number) + (track[i] as number);
    return sum;
  });
  const total = (sum: Float64Array, a: number, b: number) =>
    (sum[b] as number) - (sum[a] as number);
  const least = Math.max(2, Math.floor(STEPS / count / 5));
  /** The best cut in a stretch, and how much it explains. */
  const best = ({ from, to }: Stretch): [number, number] => {
    // Long stretches of steady sound are cut in the middle in the end.
    let [place, gain] = [Math.floor((from + to) / 2), 0];
    for (let cut = from + least; cut <= to - least; cut++) {
      let own = 0;
      for (const sum of sums) {
        const [left, right] = [total(sum, from, cut), total(sum, cut, to)];
        const apart = left / (cut - from) - right / (to - cut);
        own += apart * apart;
      }
      own *= ((cut - from) * (to - cut)) / (to - from);
      if (own > gain + 1e-9) [place, gain] = [cut, own];
    }
    return [place, gain + (to - from) * 1e-4];
  };
  const parts: Stretch[] = [{ from: 0, to: STEPS }];
  while (parts.length < count) {
    let [which, place, most] = [-1, 0, -1];
    parts.forEach((part, i) => {
      if (part.to - part.from < least * 2) return;
      const [cut, gain] = best(part);
      if (gain > most) [which, place, most] = [i, cut, gain];
    });
    if (which < 0) break;
    const { from, to } = parts[which] as Stretch;
    parts.splice(which, 1, { from, to: place }, { from: place, to });
  }
  return parts;
}

/** The measurements that are furthest above their own average in each stretch. */
function standOut(measured: readonly Float32Array[], stretches: readonly Stretch[], count: number) {
  const scores = measured.map((track) => {
    const own = stretches.map(({ from, to }) => {
      let sum = 0;
      for (let i = from; i < to; i++) sum += track[i] as number;
      return sum / (to - from);
    });
    const mean = own.reduce((a, b) => a + b, 0) / own.length;
    const spread = Math.sqrt(own.reduce((a, b) => a + (b - mean) ** 2, 0) / own.length);
    return own.map((value) => (value - mean) / (spread + 0.05));
  });
  let before: number[] = [];
  return stretches.map((_, i) => {
    const order = scores
      .map((own, track) => ({
        track,
        // What the last block showed has to stand out more to be shown again.
        score: (own[i] as number) - (before.includes(track) ? 0.8 : 0),
      }))
      .sort((a, b) => b.score - a.score || a.track - b.track)
      .slice(0, count);
    before = order.map(({ track }) => track);
    return order
      .map(({ track }, place) => ({ track, weight: 0.5 ** place }))
      .sort((a, b) => a.track - b.track);
  });
}
