import { similarity } from '../../audio/structure.ts';
import { Dots, Lines, perInk, Shapes } from '../geometry.ts';
import { type ArtInput, clamp, type Family, reader } from '../types.ts';

/** The structure of the music, drawn as a chart you could almost play from. */
export const score: Family = {
  id: 'score',
  name: 'Score',
  hint: 'What repeats, what changes and when: the music as a map.',
  forms: [
    {
      id: 'arcs',
      name: 'Echoes',
      hint: 'Arcs join moments that sound alike.',
      marks: ['mark.weight', 'mark.down', 'mark.density', 'mark.opacity'],
    },
    {
      id: 'weave',
      name: 'Weave',
      hint: 'Every moment compared with every other.',
      marks: ['mark.size', 'mark.turn', 'mark.density', 'mark.opacity'],
    },
    {
      id: 'notation',
      name: 'Notation',
      hint: 'Pitch classes as bars, attacks as circles.',
      marks: ['mark.size', 'mark.down', 'mark.density', 'mark.opacity'],
    },
  ],
  params: [
    {
      id: 'detail',
      label: 'Density',
      min: 12,
      max: 160,
      step: 1,
      hint: 'Moments compared, or steps in each row.',
    },
    {
      id: 'match',
      label: 'Match',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Higher keeps only the closest matches or clearest notes.',
      vary: 0.25,
    },
    {
      id: 'weight',
      label: 'Weight',
      min: 5,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Size of the marks.',
      vary: 0.08,
      live: true,
    },
    {
      id: 'strips',
      label: 'Strips',
      min: 1,
      max: 8,
      step: 1,
      hint: 'Rows of time on the sheet.',
      vary: 0.2,
      forms: ['notation'],
    },
    {
      id: 'events',
      label: 'Attacks',
      min: 0,
      max: 120,
      step: 1,
      hint: 'Circles at the strongest attacks, or at swells in sustained sound.',
      forms: ['notation', 'arcs'],
    },
    {
      id: 'level',
      label: 'Axis',
      min: 10,
      max: 95,
      step: 1,
      unit: '%',
      hint: 'Height of the time axis.',
      vary: 0.12,
      forms: ['arcs'],
    },
  ],
  draw(input) {
    if (input.form === 'arcs') return drawArcs(input);
    if (input.form === 'weave') return drawWeave(input);
    return drawNotation(input);
  },
};

/** Similarity spread over its own range, so any track gives a full scale of matches. */
function matches({ passage }: ArtInput, blocks: number): Float32Array {
  const { from, to } = passage.range;
  const raw = similarity(passage.map.spectrum, passage.map.chroma, blocks, from, to);
  const sorted = Float32Array.from(raw).sort();
  const low = sorted[Math.floor(sorted.length * 0.05)] as number;
  const high = sorted[Math.floor(sorted.length * 0.985)] as number;
  return raw.map((value) => clamp((value - low) / (high - low || 1)));
}

function drawArcs(input: ArtInput) {
  const { passage, box, params, ink: inkOf, dial, unit } = input;
  const get = reader(params);
  const blocks = Math.round(get('detail'));
  const alike = matches(input, blocks);
  const axis = box.y + (box.height * get('level')) / 100;
  const above = axis - box.y;
  const below = box.y + box.height - axis;
  const events = passage.landmarks(Math.round(get('events')));
  const radiusOf = (strength: number) =>
    unit * (2 + 11 * strength ** 1.4) * (0.4 + get('weight') / 100);
  // The axis starts far enough in for its circles to stay whole.
  const inset = events.reduce((most, { strength }) => Math.max(most, radiusOf(strength)), 0);
  const left = box.x + inset;
  const width = box.width - inset * 2;
  const pitch = width / blocks;
  const sections = passage.sections();
  const loud = passage.loudness(blocks);
  const centroid = passage.track(passage.map.centroid, blocks);
  const arcs = perInk(() => new Lines());
  const marks = perInk(() => new Dots());

  const found: { i: number; j: number; value: number }[] = [];
  for (let i = 0; i < blocks; i++) {
    if ((loud[i] as number) < 0.05) continue;
    for (let j = i + 3; j < blocks; j++) {
      const value = alike[i * blocks + j] as number;
      if ((loud[j] as number) < 0.05) continue;
      // Keep the crest of each match, not every neighbour of it.
      const before = alike[i * blocks + j - 1] as number;
      const after = j + 1 < blocks ? (alike[i * blocks + j + 1] as number) : 0;
      // Longer echoes say more about the form of a piece than near repeats.
      if (value >= before && value > after) {
        found.push({ i, j, value: value * (0.8 + (0.2 * (j - i)) / blocks) });
      }
    }
  }
  // Strongest first, and never two that start and end side by side. Looped music
  // would otherwise fill in solid, because every bar matches every other.
  const apart = 1.5 + (get('match') / 100) * 7;
  const most = Math.round(blocks * 2.4);
  const kept: typeof found = [];
  for (const match of found.sort((a, b) => b.value - a.value)) {
    if (kept.length >= most) break;
    if (kept.every(({ i, j }) => Math.hypot(i - match.i, j - match.j) >= apart)) kept.push(match);
  }
  const best = kept[0]?.value ?? 1;
  const worst = kept.at(-1)?.value ?? 0;
  for (const { i, j, value } of kept.sort((a, b) => a.i - b.i)) {
    const strength = best > worst ? (value - worst) / (best - worst) : 1;
    const x1 = left + (i + 0.5) * pitch;
    const x2 = left + (j + 0.5) * pitch;
    const reach = (x2 - x1) / 2;
    // Matches between different sections go above the axis, those within one go below.
    const near =
      passage.sectionAt(i / blocks, sections) === passage.sectionAt(j / blocks, sections);
    const height = Math.min(reach * (near ? 1 : 1.35), near ? below : above) * (near ? -1 : 1);
    const ink = inkOf({
      time: i / blocks,
      pitch: ((centroid[i] as number) - 0.15) * 1.5,
      level: strength,
    });
    const heavy = pitch * (dial('weight', i / blocks) / 100) * (0.1 + 0.9 * strength ** 1.5);
    const line = arcs.of(ink).begin(Math.max(0.6 * unit, heavy), i / blocks);
    const steps = Math.max(14, Math.round((reach / box.width) * 120));
    for (let s = 0; s <= steps; s++) {
      const angle = Math.PI * (1 - s / steps);
      line.to(x1 + reach + reach * Math.cos(angle), axis - height * Math.sin(angle));
    }
  }
  for (const event of events) {
    const ink = inkOf({ time: event.time, pitch: event.pitch, level: event.strength });
    marks.of(ink).add(event.time, left + event.time * width, axis, radiusOf(event.strength));
  }
  return [...arcs.layers({ smooth: true }), ...marks.layers()];
}

function drawWeave(input: ArtInput) {
  const { passage, box, params, inks, ink: inkOf, dial, unit } = input;
  const get = reader(params);
  const across = Math.round(get('detail'));
  const alike = matches(input, across);
  const loud = passage.loudness(across);
  const cutoff = (get('match') / 100) * 0.8;
  const size = Math.max(box.width, box.height) / across;
  const rows = Math.min(across, Math.round(box.height / size));
  const columns = Math.min(across, Math.round(box.width / size));
  // A sheet that is not square shows both passages whole, with cells that are not square either.
  const w = box.width / columns;
  const h = box.height / rows;
  const sections = passage.sections();
  const shapes = perInk(() => new Shapes());
  for (let r = 0; r < rows; r++) {
    const i = Math.min(across - 1, Math.floor(((r + 0.5) / rows) * across));
    for (let c = 0; c < columns; c++) {
      const j = Math.min(across - 1, Math.floor(((c + 0.5) / columns) * across));
      const value = alike[i * across + j] as number;
      const quiet = Math.min(1, 0.25 + Math.min(loud[i] as number, loud[j] as number));
      const strength = clamp((value - cutoff) / (1 - cutoff)) * quiet;
      if (strength < 0.03) continue;
      const early = Math.min(i, j) / across;
      const late = Math.max(i, j) / across;
      const share = Math.sqrt(strength) * (0.3 + (0.72 * dial('weight', late)) / 100);
      const [a, b] = [passage.sectionAt(early, sections), passage.sectionAt(late, sections)];
      const ink = inkOf({
        time: early,
        pitch: Math.abs(i - j) / across,
        level: strength,
        // Matches inside one section share its ink. Matches across sections use the last ink.
        section: a !== b ? inks.steps - 1 : inks.ramp ? a : a % Math.max(1, inks.steps - 1),
      });
      const cellWidth = w * share;
      const cellHeight = h * share;
      if (cellWidth < 0.5 * unit) continue;
      const x = box.x + (c + 0.5) * w;
      const y = box.y + (r + 0.5) * h;
      // Above the diagonal the cells are squares, below it they are diamonds.
      if (j >= i)
        shapes.of(ink).rect(late, x - cellWidth / 2, y - cellHeight / 2, cellWidth, cellHeight);
      else {
        const k = 0.66;
        shapes
          .of(ink)
          .add(late, [
            x,
            y - cellHeight * k,
            x + cellWidth * k,
            y,
            x,
            y + cellHeight * k,
            x - cellWidth * k,
            y,
          ]);
      }
    }
  }
  return shapes.layers();
}

/** Circle of fifths, so notes that sound together sit together. */
const FIFTHS = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5] as const;

function drawNotation({ passage, box, params, inks, ink: inkOf, dial, unit }: ArtInput) {
  const get = reader(params);
  const strips = Math.round(get('strips'));
  const perStrip = Math.round(get('detail'));
  const total = perStrip * strips;
  const { map } = passage;
  const weight = get('weight') / 100;
  const cutoff = 0.25 + (get('match') / 100) * 0.7;
  const stripGap = strips > 1 ? box.height * 0.045 : 0;
  const stripHeight = (box.height - stripGap * (strips - 1)) / strips;
  const lane = stripHeight / 14;
  const sections = passage.sections();
  const loud = passage.loudness(total);
  const bars = perInk(() => new Shapes());
  const rules = perInk(() => new Lines());
  const dots = perInk(() => new Dots());
  const step = box.width / perStrip;

  const notes = Array.from({ length: 12 }, (_, pitch) =>
    passage.track(
      Float32Array.from(
        { length: map.centroid.length },
        (_, c) => map.chroma[c * 12 + pitch] as number,
      ),
      total,
    ),
  );
  for (let strip = 0; strip < strips; strip++) {
    const top = box.y + strip * (stripHeight + stripGap);
    for (let l = 0; l < 12; l++) {
      const y = top + (l + 1.5) * lane;
      const pitch = FIFTHS[l] as number;
      const line = notes[pitch] as Float32Array;
      const mark = (from: number, to: number, strength: number) => {
        const t = from / total;
        const ink = inkOf({ time: t, pitch: (l + 0.5) / 12, level: strength });
        const height = lane * (dial('weight', t) / 100) * (0.18 + 0.78 * strength);
        const x = box.x + (from - strip * perStrip) * step;
        bars.of(ink).rect(t, x, y - height / 2, (to - from) * step - step * 0.18, height);
      };
      let from = -1;
      let sum = 0;
      for (let i = strip * perStrip; i <= (strip + 1) * perStrip; i++) {
        const last = i === (strip + 1) * perStrip;
        let chord = 0;
        if (!last) for (let p = 0; p < 12; p++) chord = Math.max(chord, notes[p]?.[i] as number);
        // A note prints when it stands out from the others sounding with it.
        const value = last || chord < 0.02 ? 0 : (line[i] as number) / chord;
        const on = value > cutoff && (loud[i] ?? 0) > 0.08;
        if (on && from < 0) {
          from = i;
          sum = 0;
        }
        if (on) sum += value * (loud[i] as number);
        if (!on && from >= 0) {
          mark(from, i, clamp(sum / (i - from)));
          from = -1;
        }
      }
    }
    for (const y of [top, top + stripHeight]) {
      const line = rules.of(0).begin(0.8 * unit, strip / strips);
      line.to(box.x, y);
      line.to(box.x + box.width, y);
    }
  }
  sections.slice(1, -1).forEach((time) => {
    const strip = Math.min(strips - 1, Math.floor(time * strips));
    const x = box.x + (time * strips - strip) * box.width;
    const top = box.y + strip * (stripHeight + stripGap);
    const line = rules.of(0).begin(2.4 * unit, time);
    line.to(x, top);
    line.to(x, top + stripHeight);
  });
  const ring = perInk(() => new Lines());
  for (const event of passage.landmarks(Math.round(get('events')))) {
    const strip = Math.min(strips - 1, Math.floor(event.time * strips));
    const top = box.y + strip * (stripHeight + stripGap);
    const y = top + stripHeight * (1 - clamp(event.pitch * 1.1, 0.08, 0.92));
    const radius = lane * (0.25 + 1.9 * event.strength) * (0.5 + weight * 0.6);
    // Whole, even at the very start and end of a row.
    const x = Math.min(
      box.x + box.width - radius,
      Math.max(box.x + radius, box.x + (event.time * strips - strip) * box.width),
    );
    const ink = inks.turn(1);
    // Strong attacks are solid. Weaker ones, and swells in sustained music, are open rings.
    if (event.strength > 0.6 && !event.swell) dots.of(ink).add(event.time, x, y, radius);
    else {
      const line = ring.of(ink).begin(1.6 * unit, event.time);
      for (let s = 0; s < 40; s++) {
        const angle = (s / 40) * Math.PI * 2;
        line.to(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
      }
    }
  }
  return [
    ...rules.layers(),
    ...bars.layers(),
    ...ring.layers({ smooth: true, closed: true }),
    ...dots.layers(),
  ];
}
