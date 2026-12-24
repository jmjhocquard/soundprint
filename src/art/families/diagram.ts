import { FEATURES, type FeatureId } from '../features.ts';
import { Dots, perInk, Shapes } from '../geometry.ts';
import { loudParts, shaped } from '../levels.ts';
import { clamp, type Family, reader } from '../types.ts';

const NOTES = 12;

/** Where a track is drawn: its top and its height. */
interface Lane {
  top: number;
  high: number;
}

/** Measurements of the same moments, one above the other. */
export const diagram: Family = {
  id: 'diagram',
  name: 'Tracks',
  hint: 'What was measured in the sound, one track above the other, all on the same clock.',
  forms: [
    {
      id: 'sheet',
      name: 'Sheet',
      hint: 'Loudness, registers, notes, attacks, change, brightness and stereo, cut where the music changes.',
      marks: ['mark.opacity', 'mark.density'],
      start: {
        params: { cells: 132, lead: 1, scale: 4, gap: 30, cut: 12, fill: 66, relief: 100 },
        reading: { floor: 0.05, contrast: 1.3 },
      },
    },
  ],
  params: [
    { id: 'cells', label: 'Moments', min: 24, max: 480, step: 1, hint: 'Steps from start to end.' },
    {
      id: 'lead',
      label: 'Leading track',
      min: 1,
      max: 7,
      step: 1,
      hint: 'Loudness, registers, notes, attacks, change, brightness or stereo is the large one.',
      vary: 0.4,
    },
    {
      id: 'scale',
      label: 'Lead size',
      min: 1,
      max: 16,
      step: 0.5,
      hint: 'Height of the leading track beside the others.',
    },
    {
      id: 'gap',
      label: 'Paper',
      min: 0,
      max: 80,
      step: 1,
      unit: '%',
      hint: 'Paper between the tracks.',
    },
    { id: 'cut', label: 'Cuts', min: 0, max: 60, step: 1, hint: 'Paper where a section ends.' },
    {
      id: 'fill',
      label: 'Fill',
      min: 10,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'Width of a mark in its step.',
      live: true,
    },
    {
      id: 'relief',
      label: 'Relief',
      min: 10,
      max: 100,
      step: 1,
      unit: '%',
      hint: 'How much of its track the loudest mark fills.',
      live: true,
    },
  ],
  draw(input) {
    const { passage, box, ink: inkOf, dial, reading, unit } = input;
    if (passage.silent) return [];
    const get = reader(input.params);
    const cells = Math.round(get('cells'));
    const sections = passage.sections();
    const cut = Math.min(get('cut') * unit, (box.width * 0.3) / sections.length);
    const wide = (box.width - cut * (sections.length - 2)) / cells;
    const left = (i: number) =>
      box.x + i * wide + cut * passage.sectionAt((i + 0.5) / cells, sections);

    const lead = Math.round(get('lead')) - 1;
    const plain = [2.2, 3.6, 3, 1.8, 1, 1, 1];
    const heights = plain.map((h, i) => (i === lead ? h * get('scale') : h));
    const sum = heights.reduce((a, b) => a + b, 0);
    const paper = (box.height * (get('gap') / 100) * 0.5) / (heights.length - 1);
    const each = (box.height - paper * (heights.length - 1)) / sum;
    const lanes: Lane[] = [];
    let top = box.y;
    for (const h of heights) {
      lanes.push({ top, high: h * each });
      top += h * each + paper;
    }
    const shapes = perInk(() => new Shapes());
    const dots = perInk(() => new Dots());
    const loud = loudParts(passage, cells, reading);
    const tone = passage.track(passage.map.centroid, cells);
    const right = box.x + box.width;
    const block = (
      time: number,
      pitch: number,
      level: number,
      x: number,
      y: number,
      w: number,
      h: number,
    ) => {
      const from = Math.max(box.x, x);
      shapes
        .of(inkOf({ time, pitch, level }))
        .rect(time, from, y, Math.min(right, x + w) - from, h);
    };
    const relief = (i: number) => dial('relief', (i + 0.5) / cells) / 100;
    const bar = (i: number, y: number, high: number, pitch: number, level: number, share = 1) => {
      const time = (i + 0.5) / cells;
      const w = wide * (dial('fill', time) / 100) * share;
      if (high >= 0.3 * unit) block(time, pitch, level, left(i) + (wide - w) / 2, y, w, high);
    };
    const read = (id: FeatureId) => {
      const value = FEATURES[id].read(passage);
      return (i: number) => value((i + 0.5) / cells);
    };

    // Loudness, both ways from the middle.
    {
      const { top, high } = lanes[0] as Lane;
      for (let i = 0; i < cells; i++) {
        const h = Math.max(0.006, (loud[i] as number) * relief(i)) * high;
        bar(i, top + (high - h) / 2, h, tone[i] as number, loud[i] as number);
      }
    }
    // Eight registers, high ones on top, standing on their own line.
    {
      const { top, high } = lanes[1] as Lane;
      const rows = 8;
      const grid = passage.grid(cells, rows, reading);
      for (let r = 0; r < rows; r++) {
        for (let i = 0; i < cells; i++) {
          const level = grid.values[r * cells + i] as number;
          const h = level * relief(i) * (high / rows) * 0.92;
          bar(i, top + (rows - r) * (high / rows) - h, h, (r + 0.5) / rows, level);
        }
      }
    }
    // Twelve notes, as long as they last.
    {
      const { top, high } = lanes[2] as Lane;
      const row = high / NOTES;
      for (let n = 0; n < NOTES; n++) {
        const source = passage.map.chroma.filter((_, at) => at % NOTES === n);
        const track = passage.track(source as Float32Array, cells);
        track.forEach((value, i) => {
          if (value < 0.16) return;
          const h = row * 0.7 * clamp(value * 1.6) * relief(i);
          const time = (i + 0.5) / cells;
          const y = top + (NOTES - n - 0.5) * row - h / 2;
          block(time, n / NOTES, clamp(value * 2), left(i), y, wide * 1.02, h);
        });
      }
    }
    // Attacks, where they fall in time and pitch.
    {
      const { top, high } = lanes[3] as Lane;
      // Music without attacks still has places where a register swells.
      const onsets = passage.landmarks(400);
      const low = Math.min(...onsets.map(({ pitch }) => pitch));
      const span = Math.max(0.05, Math.max(...onsets.map(({ pitch }) => pitch)) - low);
      for (const { time, strength, pitch } of onsets) {
        const i = time * cells;
        const x = left(Math.min(cells - 1, Math.floor(i))) + (i % 1) * wide;
        const r = Math.min(high / 6, wide * 2) * (0.2 + 0.8 * strength);
        const y = top + r + (1 - (pitch - low) / span) * (high - 2 * r);
        dots
          .of(inkOf({ time: clamp(time), pitch, level: strength }))
          .add(clamp(time), clamp(x, box.x + r, box.x + box.width - r), y, r);
      }
    }
    // Change, as a bar code.
    {
      const { top, high } = lanes[4] as Lane;
      const change = read('change');
      for (let i = 0; i < cells; i++) {
        const level = shaped(change(i), reading);
        if (level > 0.03) bar(i, top, high, tone[i] as number, level, level);
      }
    }
    // Brightness, as a step line.
    {
      const { top, high } = lanes[5] as Lane;
      const bright = read('brightness');
      const thick = Math.max(1.2 * unit, high * 0.05);
      for (let i = 0; i < cells; i++) {
        const level = bright(i);
        bar(
          i,
          top + (1 - level) * (high - thick),
          thick,
          tone[i] as number,
          loud[i] as number,
          1.6,
        );
      }
    }
    // Stereo: right goes up, left goes down.
    {
      const { top, high } = lanes[6] as Lane;
      const side = passage.track(passage.map.balance, cells);
      for (let i = 0; i < cells; i++) {
        const h = clamp(side[i] as number, -1, 1) * relief(i) * (high / 2);
        bar(
          i,
          top + high / 2 - Math.max(0, h),
          Math.max(Math.abs(h), 0.6 * unit),
          tone[i] as number,
          loud[i] as number,
        );
      }
    }
    return [...shapes.layers(), ...dots.layers()];
  },
};
