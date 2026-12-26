import type { InkMode } from '../art/inks.ts';
import type { Reading } from '../art/passage.ts';
import type { Params } from '../art/types.ts';
import type { TextCase } from '../doc/types.ts';

/** What a preset is good for. It fits every sheet, but was looked at on these. */
export const USES = ['Sleeve', 'Poster', 'Gallery print', 'Flyer', 'Programme'] as const;
export type Use = (typeof USES)[number];

/**
 * A composition: what is drawn, in which colours, how it is laid out, set and
 * printed. It is made into ordinary objects, so all of it can be changed.
 */
export interface Recipe {
  id: string;
  name: string;
  /** Family and form of the artwork, such as `optic/beat`. */
  art: string;
  /** Settings that differ from where the form starts. */
  params?: Params;
  reading?: Reading;
  /** What decides the ink of a mark. */
  by: InkMode;
  /** A gradient of `RAMPS` in place of the inks, and how many steps it is printed in. */
  ramp?: readonly [id: string, steps: number];
  overprint?: boolean;
  seed?: number;
  palette: string;
  layout: string;
  /** Size of the title, as a share of the largest that fits. */
  title?: number;
  /** Size of the small lines, in thousandths of the short side. */
  small?: number;
  font: string;
  cut?: Readonly<Record<string, number>>;
  italic?: boolean;
  letters?: TextCase;
  tracking?: number;
  leading?: number;
  text: string;
  /** Size of the artist, in sizes of the small lines. The layout decides if left out. */
  artist?: number;
  /**
   * How many of the measured figures are printed, length, pulse and attacks first.
   * If left out, those three, and all six where the layout sets a table.
   */
  figures?: number;
  finish?: string;
  uses: readonly Use[];
}

export interface PresetCollection {
  id: string;
  name: string;
  says: string;
  recipes: readonly Recipe[];
}

/** Lifts a quiet break, which would stand between two loud blocks as a bare column. */
const EVEN = { reading: { floor: 0.2, contrast: 1.2, even: 1 } } as const;

const SLEEVE: readonly Use[] = ['Sleeve'];
const POSTER: readonly Use[] = ['Poster'];
const BOTH: readonly Use[] = ['Sleeve', 'Poster'];
const WALL: readonly Use[] = ['Gallery print'];
const FLYER: readonly Use[] = ['Flyer', 'Poster'];
const HALL: readonly Use[] = ['Programme', 'Poster'];

/** After schools and habits of printing, never after one work or one brand. */
export const COLLECTIONS: readonly PresetCollection[] = [
  {
    id: 'swiss',
    name: 'Swiss Modernism',
    says: 'A grid, one grotesque and one loud colour.',
    recipes: [
      {
        ...{ id: 'tonhalle', name: 'Tonhalle', art: 'chord/nest', by: 'one' },
        ...{ params: { frame: 80 }, palette: 'red-square', layout: 'modules' },
        ...{ font: 'inter', cut: { wght: 700 } },
        ...{ tracking: -0.045, leading: 0.95, text: 'inter', uses: HALL },
      },
      {
        ...{ id: 'platform-nine', name: 'Platform nine', art: 'wave/comb', by: 'one' },
        ...{ params: { blocks: 28, gap: 8, teeth: 20 }, palette: 'timetable', layout: 'band' },
        ...{ font: 'schibsted-grotesk', cut: { wght: 800 }, tracking: -0.04 },
        ...{ text: 'ibm-plex-sans', uses: POSTER },
      },
      {
        ...{ id: 'lakeside', name: 'Lakeside', art: 'optic/shift', by: 'section' },
        ...{ palette: 'lake', layout: 'flush', font: 'work-sans', cut: { wght: 600 } },
        ...{ tracking: -0.05, leading: 0.92, text: 'work-sans', uses: HALL },
      },
      {
        ...{ id: 'white-cross', name: 'White on red', art: 'pulse/quarters', by: 'one' },
        ...{ params: { least: 80 }, palette: 'red-ground', layout: 'plate', font: 'archivo' },
        ...{ cut: { wght: 700 }, tracking: -0.04, text: 'archivo', uses: BOTH },
      },
    ],
  },
  {
    id: 'letters',
    name: 'Experimental Typography',
    says: 'Letterforms that do half of the drawing.',
    recipes: [
      {
        ...{ id: 'lava-lamp', name: 'Lava lamp', art: 'liquid/drops', by: 'one' },
        ...{ palette: 'marmalade', layout: 'loud', font: 'pilowlava', text: 'space-grotesk' },
        ...{ figures: 2, uses: POSTER },
      },
      {
        ...{ id: 'murmur', name: 'Murmur', art: 'field/eddies', by: 'one' },
        ...{ palette: 'lilac-issue', layout: 'column', font: 'le-murmure', text: 'spectral' },
        ...{ ...EVEN, leading: 0.86, uses: POSTER },
      },
      {
        ...{ id: 'shutter', name: 'Shutter', art: 'optic/nest', by: 'one' },
        ...{ palette: 'one-black', layout: 'split', font: 'facade', text: 'fragment-mono' },
        ...{ uses: POSTER },
      },
      {
        ...{ id: 'odd-voice', name: 'Odd voice', art: 'script/signs', by: 'section' },
        ...{ params: { lines: 120 }, palette: 'salmon-pages', layout: 'overhang' },
        ...{ font: 'savate', text: 'work-sans', uses: POSTER },
      },
    ],
  },
  {
    id: 'japan',
    name: 'Japanese Editorial',
    says: 'Obi strips, dyed cloth and much quiet paper.',
    recipes: [
      {
        ...{ id: 'indigo-obi', name: 'Indigo obi', art: 'tiles/fans', by: 'section' },
        ...{ palette: 'indigo-dye', layout: 'obi', font: 'zen-antique', text: 'zen-kurenaido' },
        ...{ uses: SLEEVE },
      },
      {
        ...{ id: 'seal', name: 'Seal', art: 'polar/burst', by: 'one' },
        ...{ params: { rings: 14, size: 54, hole: 6, x: 0, y: 0, fill: 90 }, palette: 'vermilion' },
        ...{ layout: 'mat', font: 'yuji-boku', text: 'kaisei-decol' },
        ...{ uses: WALL },
      },
      {
        ...{ id: 'summer-lantern', name: 'Summer lantern', art: 'wave/column', by: 'level' },
        ...{ palette: 'night-festival', layout: 'spine', font: 'dela-gothic-one' },
        ...{ text: 'zen-kurenaido', uses: POSTER },
      },
      {
        ...{ id: 'moss-garden', name: 'Moss garden', art: 'mosaic/stones', by: 'level' },
        ...{ params: { pieces: 110, variety: 95, gap: 6, round: 70 }, palette: 'plum-and-moss' },
        ...{ layout: 'open', font: 'kaisei-decol' },
        ...{ text: 'klee-one', figures: 2, uses: WALL },
      },
      {
        ...{ id: 'bare-plum', name: 'Bare plum', art: 'growth/roots', by: 'one' },
        ...{ params: { from: 2, bend: 80, thick: 70 }, palette: 'vermilion', layout: 'obi' },
        ...{ font: 'zen-kurenaido', text: 'zen-kurenaido', finish: 'rag', uses: BOTH },
      },
    ],
  },
  {
    id: 'jazz',
    name: 'Modern Jazz',
    says: 'Two inks, tight type and a figure cut with scissors.',
    recipes: [
      {
        ...{ id: 'late-set', name: 'Late set', art: 'blocks/halves', by: 'section' },
        ...{ palette: 'blue-hour', layout: 'columns', font: 'league-gothic', letters: 'lower' },
        ...{ text: 'work-sans', uses: SLEEVE },
      },
      {
        ...{ id: 'quartet', name: 'Quartet', art: 'hatch/vessels', by: 'section' },
        ...{ palette: 'midnight-quartet', layout: 'masthead', font: 'bodoni', italic: true },
        ...{ text: 'jost', uses: SLEEVE },
      },
      {
        ...{ id: 'cool-side', name: 'Cool side', art: 'ribbon/river', by: 'section' },
        ...{ palette: 'cool-session', layout: 'plate', font: 'league-spartan', letters: 'lower' },
        ...{ cut: { wght: 700 }, tracking: -0.05, text: 'league-spartan', uses: SLEEVE },
      },
      {
        ...{ id: 'brass-section', name: 'Brass section', art: 'pulse/moons', by: 'level' },
        ...{ params: { merge: 2, least: 70 }, palette: 'brass', layout: 'band' },
        ...{ font: 'alfa-slab-one', text: 'zilla-slab', small: 20, finish: 'rag', uses: BOTH },
      },
    ],
  },
  {
    id: 'ambient',
    name: 'Ambient Editions',
    says: 'Slow drawings, pale inks and small words.',
    recipes: [
      {
        ...{ id: 'weather-station', name: 'Weather station', art: 'liquid/ripple', by: 'level' },
        ...{ params: { drops: 9, gap: 12, weight: 5 }, ramp: ['light', 7], palette: 'fog' },
        ...{ layout: 'caption', font: 'instrument-serif', italic: true },
        ...{ text: 'instrument-sans', figures: 2, uses: WALL },
      },
      {
        ...{ id: 'dawn-chorus', name: 'Dawn chorus', art: 'grain/planets', by: 'level' },
        ...{ palette: 'airfield-at-dawn', layout: 'split', font: 'cormorant' },
        ...{ cut: { wght: 400 }, text: 'cormorant', small: 19, figures: 2, uses: SLEEVE },
      },
      {
        ...{ id: 'ice-core', name: 'Ice core', art: 'mosaic/stones', by: 'level' },
        ...{ params: { pieces: 140, variety: 95, round: 20, fade: 20 }, palette: 'under-ice' },
        ...{ layout: 'caption', font: 'italiana', text: 'manrope', uses: WALL },
      },
      {
        ...{ id: 'long-grass', name: 'Long grass', art: 'trails/plumes', by: 'pitch' },
        ...{ palette: 'slow-green', layout: 'bare', font: 'forum', text: 'spectral' },
        ...{ finish: 'rag', uses: WALL },
      },
    ],
  },
  {
    id: 'techno',
    name: 'Underground Techno',
    says: 'Copied flyers, hard rhythm and no pictures.',
    recipes: [
      {
        ...{ id: 'basement', name: 'Basement', art: 'raster/switch', by: 'one' },
        ...{ palette: 'bone-on-black', layout: 'loud', font: 'special-gothic-expanded-one' },
        ...{ letters: 'upper', tracking: -0.03, leading: 0.9, text: 'jetbrains-mono' },
        ...{ finish: 'copy', uses: FLYER },
      },
      {
        ...{ id: 'phosphor-room', name: 'Phosphor room', art: 'phase/figure', by: 'level' },
        ...{ palette: 'phosphor', layout: 'index', font: 'departure-mono' },
        ...{ letters: 'upper', text: 'departure-mono', uses: FLYER },
      },
      {
        ...{ id: 'four-to-the-floor', name: 'Four to the floor', art: 'modules/stack', by: 'one' },
        ...{ palette: 'hazard', layout: 'spine', font: 'tanklager', letters: 'upper' },
        ...{ text: 'monaspace-krypton', uses: FLYER },
      },
      {
        ...{ id: 'broken-signal', name: 'Broken signal', art: 'raster/zebra', by: 'section' },
        ...{ palette: 'signal', layout: 'masthead', font: 'unbounded', cut: { wght: 800 } },
        ...{ letters: 'upper', text: 'jetbrains-mono', uses: FLYER },
      },
    ],
  },
  {
    id: 'brutalist',
    name: 'Brutalist Posters',
    says: 'Raw size, raw paper, nothing softened.',
    recipes: [
      {
        ...{ id: 'poured-concrete', name: 'Poured concrete', art: 'blocks/plan', by: 'section' },
        ...{ palette: 'concrete', layout: 'loud', font: 'anton', letters: 'upper' },
        ...{ leading: 0.98, text: 'space-mono', finish: 'copy', uses: POSTER },
      },
      {
        ...{ id: 'formwork', name: 'Formwork', art: 'loom/cloth', by: 'pitch' },
        ...{ params: { threads: 20, fields: 5, gap: 2, fringe: 0 } },
        ...{ palette: 'board-marks', layout: 'loud', font: 'mattone', letters: 'upper' },
        ...{ text: 'dm-mono', uses: POSTER },
      },
      {
        ...{ id: 'warning-tape', name: 'Warning tape', art: 'coil/maze', by: 'one' },
        ...{ palette: 'timetable', layout: 'band', font: 'rubik-mono-one', letters: 'upper' },
        ...{ tracking: -0.06, text: 'space-mono', uses: POSTER },
      },
      {
        ...{ id: 'red-alarm', name: 'Red alarm', art: 'polar/bends', by: 'section' },
        ...{ palette: 'raw-red', layout: 'masthead', font: 'boldonse', letters: 'upper' },
        ...{ text: 'ibm-plex-mono', uses: POSTER },
      },
      {
        ...{ id: 'tower-blocks', name: 'Tower blocks', art: 'solids/cubes', by: 'level' },
        ...{ params: { across: 5, height: 12, tops: 0, stripes: 7 }, palette: 'concrete' },
        ...{ layout: 'loud', font: 'archivo', cut: { wght: 900 }, letters: 'upper' },
        ...{ text: 'archivo', finish: 'copy', uses: BOTH },
      },
    ],
  },
  {
    id: 'riso',
    name: 'Risograph Editions',
    says: 'Two drums, a little out of place.',
    recipes: [
      {
        ...{ id: 'second-drum', name: 'Second drum', art: 'liquid/ripple', by: 'section' },
        ...{ overprint: true, palette: 'pink-and-blue', layout: 'plate', font: 'cooper' },
        ...{ text: 'dm-sans', finish: 'riso', uses: BOTH },
      },
      {
        ...{ id: 'paper-jam', name: 'Paper jam', art: 'diagram/montage', by: 'section' },
        ...{
          params: { cuts: 5, detail: 4 },
          overprint: true,
          palette: 'teal-and-orange',
          layout: 'columns',
        },
        ...{ font: 'bricolage-grotesque', cut: { wght: 800 }, text: 'newsreader' },
        ...{ finish: 'riso', uses: BOTH },
      },
      {
        ...{ id: 'violet-hour', name: 'Violet hour', art: 'orbit/halo', by: 'section' },
        ...{ params: { turns: 22, weight: 100 }, overprint: true, palette: 'pink-and-blue' },
        ...{ layout: 'centred', font: 'fraunces', cut: { wght: 700 }, text: 'dm-sans' },
        ...{ finish: 'riso', uses: SLEEVE },
      },
      {
        ...{ id: 'sunflower-press', name: 'Sunflower press', art: 'mosaic/shards', by: 'section' },
        ...{ overprint: true, palette: 'sunflower-drum', layout: 'label', font: 'chunk' },
        ...{ text: 'work-sans', finish: 'riso', uses: BOTH },
      },
      {
        ...{ id: 'seed-head', name: 'Seed head', art: 'growth/bloom', by: 'level' },
        ...{ params: { petals: 420, open: 30, half: 70 }, palette: 'sunflower-drum' },
        ...{ layout: 'band', font: 'cooper', text: 'space-mono', finish: 'riso', uses: POSTER },
      },
    ],
  },
  {
    id: 'bauhaus',
    name: 'Bauhaus Geometry',
    says: 'Circles, bars and primary colours put to work.',
    recipes: [
      {
        ...{ id: 'workshop-week', name: 'Workshop week', art: 'modules/construct', by: 'section' },
        ...{ palette: 'workshop', layout: 'flush', font: 'jost', cut: { wght: 700 } },
        ...{ letters: 'lower', tracking: -0.03, text: 'jost', uses: POSTER },
      },
      {
        ...{ id: 'loom-hall', name: 'Loom hall', art: 'loom/cloth', by: 'section' },
        ...{ palette: 'weaving-room', layout: 'plate', font: 'josefin-sans' },
        ...{ cut: { wght: 700 }, letters: 'lower', text: 'josefin-sans', uses: WALL },
      },
      {
        ...{ id: 'blue-disc-ballet', name: 'Disc ballet', art: 'orbit/needles', by: 'section' },
        ...{ params: { turns: 22, x: 0, y: 0, size: 100, hole: 24, weight: 90 } },
        ...{ palette: 'blue-disc', layout: 'sleeve' },
        ...{ font: 'league-spartan', cut: { wght: 800 }, letters: 'lower' },
        ...{ text: 'league-spartan', uses: SLEEVE },
      },
      {
        ...{ id: 'grey-stage-play', name: 'Stage plan', art: 'tiles/fans', by: 'section' },
        ...{ params: { across: 3, split: 30, lines: 2, weight: 100 }, palette: 'workshop' },
        ...{ layout: 'overhang', font: 'staatliches', letters: 'upper', text: 'jost', uses: HALL },
      },
      {
        ...{ id: 'skyline', name: 'Skyline', art: 'solids/cubes', by: 'pitch' },
        ...{ palette: 'workshop', layout: 'plate', font: 'jost', cut: { wght: 700 } },
        ...{ letters: 'lower', text: 'jost', uses: POSTER },
      },
    ],
  },
  {
    id: 'optical',
    name: 'Optical Art',
    says: 'Lines that will not lie flat.',
    recipes: [
      {
        ...{ id: 'standing-wave', name: 'Standing wave', art: 'optic/beat', by: 'one' },
        ...{ palette: 'one-black', layout: 'sleeve', font: 'syne', cut: { wght: 800 } },
        ...{ text: 'inter', figures: 2, uses: BOTH },
      },
      {
        ...{ id: 'dazzle-ship', name: 'Dazzle ship', art: 'raster/zebra', by: 'one' },
        ...{ params: { strips: 1, soften: 70 }, palette: 'press', layout: 'label' },
        ...{ font: 'unbounded', cut: { wght: 700 }, letters: 'upper', text: 'manrope' },
        ...{ uses: BOTH },
      },
      {
        ...{ id: 'drum-tunnel', name: 'Drum tunnel', art: 'optic/nest', by: 'section' },
        ...{ params: { twist: 32, across: 22 }, palette: 'magenta-sky', layout: 'bare' },
        ...{ font: 'monoton', text: 'jost', uses: WALL },
      },
      {
        ...{ id: 'slipped-grid', name: 'Slipped grid', art: 'optic/beat', by: 'section' },
        ...{ params: { across: 10, sources: 3, weight: 60 }, palette: 'cobalt' },
        ...{ layout: 'flush', font: 'krona-one', text: 'manrope', uses: WALL },
      },
    ],
  },
  {
    id: 'spectral',
    name: 'Spectral Studies',
    says: 'The sound sorted by pitch and laid open.',
    recipes: [
      {
        ...{ id: 'warm-spectrum', name: 'Warm spectrum', art: 'polar/burst', by: 'level' },
        ...{ params: { size: 150, x: 0, y: 50, rings: 16, fill: 90 }, ramp: ['embers', 9] },
        ...{ palette: 'graphite', layout: 'masthead', font: 'space-grotesk', cut: { wght: 500 } },
        ...{ tracking: -0.04, text: 'space-mono', uses: WALL },
      },
      {
        ...{ id: 'partials', name: 'Partials', art: 'chord/nest', by: 'section' },
        ...{ params: { moments: 40, notes: 6, weight: 80 }, palette: 'proof' },
        ...{ layout: 'index', font: 'geist', cut: { wght: 600 }, tracking: -0.05 },
        ...{ text: 'geist-mono', uses: HALL },
      },
      {
        ...{ id: 'night-spectrum', name: 'Night spectrum', art: 'field/eddies', by: 'pitch' },
        ...{ ...EVEN, ramp: ['hues', 10], palette: 'signal', layout: 'split', font: 'sora' },
        ...{ cut: { wght: 600 }, text: 'dm-mono', uses: WALL },
      },
      {
        ...{ id: 'depth-sounding', name: 'Depth sounding', art: 'phase/column', by: 'level' },
        ...{ params: { count: 48 }, ramp: ['hues', 10], palette: 'bone-on-black' },
        ...{ layout: 'column', font: 'archivo', cut: { wght: 500 }, text: 'fragment-mono' },
        ...{ uses: WALL },
      },
    ],
  },
  {
    id: 'data',
    name: 'Data Art',
    says: 'Measurements first, set like a report.',
    recipes: [
      {
        ...{ id: 'field-report', name: 'Field report', art: 'score/arcs', by: 'section' },
        ...{ palette: 'mint', layout: 'index', font: 'ibm-plex-sans', cut: { wght: 600 } },
        ...{ tracking: -0.03, text: 'ibm-plex-mono', uses: HALL },
      },
      {
        ...{ id: 'recurrence', name: 'Recurrence', art: 'score/weave', by: 'section' },
        ...{ params: { match: 60 }, palette: 'newsprint', layout: 'column', font: 'martian-mono' },
        ...{ cut: { wght: 400, wdth: 100 }, tracking: -0.06, text: 'martian-mono' },
        ...{ small: 13, uses: HALL },
      },
      {
        ...{ id: 'amber-terminal', name: 'Amber terminal', art: 'script/page', by: 'level' },
        ...{ palette: 'amber-screen', layout: 'modules' },
        ...{ font: 'vt323', letters: 'upper', text: 'vt323', small: 22, figures: 6 },
        ...{ uses: FLYER },
      },
      {
        ...{ id: 'patch-list', name: 'Patch list', art: 'wave/pen', by: 'section' },
        ...{ palette: 'patch-bay', layout: 'plate', font: 'space-mono', cut: { wght: 700 } },
        ...{ tracking: -0.05, text: 'space-mono', small: 15, figures: 6, uses: BOTH },
      },
    ],
  },
  {
    id: 'gallery',
    name: 'Minimal Gallery',
    says: 'One figure, one label, a white wall.',
    recipes: [
      {
        ...{ id: 'single-line', name: 'Single line', art: 'phase/figure', by: 'one' },
        ...{ params: { count: 1, length: 60, weight: 6 }, palette: 'one-black' },
        ...{ layout: 'open', font: 'instrument-sans', cut: { wght: 500 }, title: 0.6 },
        ...{ text: 'instrument-sans', figures: 1, uses: WALL },
      },
      {
        ...{ id: 'red-dot', name: 'Red dot', art: 'coil/beads', by: 'level' },
        ...{ params: { least: 60 }, palette: 'a-single-red', layout: 'mat', font: 'work-sans' },
        ...{ cut: { wght: 400 }, text: 'work-sans', figures: 1, uses: WALL },
      },
      {
        ...{ id: 'blue-study', name: 'Blue study', art: 'field/rings', by: 'one' },
        ...{
          params: { force: 20 },
          palette: 'blue-room',
          layout: 'caption',
          font: 'eb-garamond',
          italic: true,
        },
        ...{ text: 'eb-garamond', small: 18, figures: 2, uses: WALL },
      },
      {
        ...{ id: 'black-room', name: 'Black room', art: 'orbit/groove', by: 'one' },
        ...{ palette: 'bone-on-black', layout: 'round', title: 0.8, font: 'josefin-sans' },
        ...{ text: 'raleway', figures: 1, uses: WALL },
      },
      {
        ...{ id: 'root-note', name: 'Root note', art: 'growth/roots', by: 'pitch' },
        ...{ params: { detail: 100, tips: 9, thick: 40 }, palette: 'graphite', layout: 'mat' },
        ...{ font: 'spectral', text: 'spectral', finish: 'rag', uses: WALL },
      },
    ],
  },
  {
    id: 'psychedelic',
    name: 'Psychedelic',
    says: 'Colours that hum against each other.',
    recipes: [
      {
        ...{ id: 'liquid-show', name: 'Liquid show', art: 'liquid/pour', by: 'section' },
        ...{ palette: 'liquid-light', layout: 'label', font: 'shrikhand', text: 'dm-sans' },
        ...{ uses: BOTH },
      },
      {
        ...{ id: 'magenta-choir', name: 'Magenta choir', art: 'field/eddies', by: 'pitch' },
        ...{ ...EVEN, params: { weight: 5, lines: 60, swell: 90 }, palette: 'magenta-sky' },
        ...{ layout: 'masthead', font: 'gulax', text: 'space-grotesk', uses: POSTER },
      },
      {
        ...{ id: 'moss-parade', name: 'Moss parade', art: 'ribbon/braid', by: 'section' },
        ...{ palette: 'moss-dream', layout: 'overhang', font: 'basteleur', text: 'eb-garamond' },
        ...{ small: 19, uses: POSTER },
      },
      {
        ...{ id: 'marmalade-sun', name: 'Marmalade sun', art: 'polar/burst', by: 'section' },
        ...{ palette: 'marmalade', layout: 'spine' },
        ...{ font: 'manosque', text: 'josefin-sans', uses: BOTH },
      },
      {
        ...{ id: 'dahlia', name: 'Dahlia', art: 'growth/bloom', by: 'section' },
        ...{ palette: 'magenta-sky', layout: 'overhang', font: 'gravitas-one' },
        ...{ text: 'work-sans', uses: BOTH },
      },
    ],
  },
  {
    id: 'editorial',
    name: 'Contemporary Editorial',
    says: 'Magazine covers and long headlines.',
    recipes: [
      {
        ...{ id: 'cover-story', name: 'Cover story', art: 'hatch/spheres', by: 'section' },
        ...{ palette: 'oxblood-and-sky', layout: 'masthead', font: 'gloock' },
        ...{ tracking: -0.02, text: 'instrument-sans', uses: POSTER },
      },
      {
        ...{ id: 'supplement', name: 'Supplement', art: 'mosaic/shards', by: 'level' },
        ...{ params: { pieces: 24, tilt: 0 }, palette: 'lime-supplement', layout: 'columns' },
        ...{ font: 'fraunces', cut: { wght: 500 }, tracking: -0.04, text: 'dm-sans' },
        ...{ uses: POSTER },
      },
      {
        ...{ id: 'pink-pages', name: 'Pink pages', art: 'script/page', by: 'one' },
        ...{ palette: 'salmon-pages', layout: 'index', font: 'playfair-display' },
        ...{ cut: { wght: 700 }, text: 'source-serif-4', uses: HALL },
      },
      {
        ...{ id: 'lilac-interview', name: 'Lilac interview', art: 'trails/comets', by: 'section' },
        ...{ palette: 'lilac-issue', layout: 'split', font: 'nyght-serif', text: 'geist' },
        ...{ uses: BOTH },
      },
    ],
  },
  {
    id: 'mono',
    name: 'Monochrome Studies',
    says: 'One ink, and all that can be done with it.',
    recipes: [
      {
        ...{ id: 'copperplate', name: 'Copperplate', art: 'raster/engraving', by: 'one' },
        ...{ params: { pitch: 60, angle: 0, strips: 5 }, palette: 'kraft', layout: 'plate' },
        ...{ font: 'sorts-mill-goudy', letters: 'upper', tracking: 0.02 },
        ...{ text: 'sorts-mill-goudy', small: 19, finish: 'rag', uses: WALL },
      },
      {
        ...{ id: 'graphite-drift', name: 'Graphite drift', art: 'grain/spray', by: 'level' },
        ...{ palette: 'graphite', layout: 'sleeve', font: 'manrope', cut: { wght: 300 } },
        ...{ text: 'manrope', figures: 2, uses: SLEEVE },
      },
      {
        ...{ id: 'black-comb', name: 'Black comb', art: 'wave/comb', by: 'one' },
        ...{ params: { blocks: 120 }, palette: 'one-black', layout: 'bare' },
        ...{ font: 'inter', text: 'inter', uses: WALL },
      },
      {
        ...{ id: 'tied-off', name: 'Tied off', art: 'loom/knot', by: 'one' },
        ...{ palette: 'newsprint', layout: 'centred', font: 'bodoni', text: 'jost' },
        ...{ finish: 'rag', uses: WALL },
      },
    ],
  },
  {
    id: 'sleeves',
    name: 'Record Sleeve Editions',
    says: 'Made for a square, with a spine and a back.',
    recipes: [
      {
        ...{ id: 'locked-groove', name: 'Locked groove', art: 'orbit/needles', by: 'level' },
        ...{ params: { x: 0, y: 0, size: 180, hole: 20 }, palette: 'orange', layout: 'bare' },
        ...{ font: 'schibsted-grotesk', text: 'schibsted-grotesk', uses: SLEEVE },
      },
      {
        ...{ id: 'side-one', name: 'Side one', art: 'orbit/groove', by: 'section' },
        ...{ params: { turns: 30, relief: 16, size: 150, x: 20, y: 10, weight: 90 } },
        ...{
          palette: 'walnut',
          layout: 'masthead',
          font: 'limelight',
          letters: 'upper',
          text: 'josefin-sans',
        },
        ...{ uses: SLEEVE },
      },
      {
        ...{ id: 'import-copy', name: 'Import copy', art: 'coil/beads', by: 'section' },
        ...{ params: { least: 60 }, palette: 'bottle', layout: 'obi', font: 'syne' },
        ...{ cut: { wght: 700 }, text: 'inter', uses: SLEEVE },
      },
      {
        ...{ id: 'white-label', name: 'White label', art: 'script/signs', by: 'one' },
        ...{ palette: 'proof', layout: 'label', font: 'special-elite' },
        ...{ text: 'special-elite', uses: SLEEVE },
      },
    ],
  },
  {
    id: 'festival',
    name: 'Festival Posters',
    says: 'Big names, seen from across the street.',
    recipes: [
      {
        ...{ id: 'main-stage', name: 'Main stage', art: 'ribbon/braid', by: 'section' },
        ...{ params: { bands: 3, stripes: 5 }, palette: 'marigold', layout: 'loud' },
        ...{ font: 'big-shoulders', cut: { wght: 800 }, letters: 'upper', leading: 0.88 },
        ...{ text: 'ibm-plex-mono', finish: 'screen', uses: POSTER },
      },
      {
        ...{ id: 'open-air', name: 'Open air', art: 'liquid/ripple', by: 'level' },
        ...{
          params: { hollow: 0 },
          palette: 'moss-dream',
          layout: 'band',
          font: 'bungee',
          letters: 'upper',
        },
        ...{ text: 'barlow-condensed', small: 20, uses: POSTER },
      },
      {
        ...{ id: 'last-train-home', name: 'Last train home', art: 'blocks/halves', by: 'level' },
        ...{ params: { tilt: 45, areas: 12 }, palette: 'blotting', layout: 'flush' },
        ...{ font: 'sofia-sans-extra-condensed', cut: { wght: 900 }, letters: 'upper' },
        ...{ leading: 0.84, text: 'archivo', finish: 'screen', uses: POSTER },
      },
      {
        ...{ id: 'playbill', name: 'Playbill', art: 'modules/stack', by: 'section' },
        ...{ params: { across: 6 }, palette: 'mint', layout: 'columns', font: 'league-gothic' },
        ...{ letters: 'upper', text: 'goudy-bookletter-1911', small: 19, uses: POSTER },
      },
    ],
  },
  {
    id: 'archive',
    name: 'Archive Series',
    says: 'Catalogue cards, labels and old stock.',
    recipes: [
      {
        ...{ id: 'reel-box', name: 'Reel box', art: 'score/notation', by: 'one' },
        ...{ palette: 'kraft', layout: 'modules', font: 'courier-prime', cut: { wght: 700 } },
        ...{ letters: 'upper', text: 'courier-prime', finish: 'rag', uses: HALL },
      },
      {
        ...{ id: 'field-recording', name: 'Field recording', art: 'wave/pen', by: 'level' },
        ...{ params: { rows: 9, loops: 1.6, weight: 6 }, palette: 'bottle', layout: 'caption' },
        ...{ font: 'fragment-mono', text: 'fragment-mono', uses: WALL },
      },
      {
        ...{ id: 'black-letter-mass', name: 'Black letter', art: 'loom/knot', by: 'section' },
        ...{
          params: { threads: 5, weight: 90, clear: 0, open: 18 },
          palette: 'oxblood-and-sky',
          layout: 'spine',
        },
        ...{ font: 'grenze-gotisch', cut: { wght: 700 }, text: 'ibm-plex-sans', uses: BOTH },
      },
      {
        ...{ id: 'deposit-copy', name: 'Deposit copy', art: 'raster/engraving', by: 'section' },
        ...{ params: { pitch: 110, angle: 20, strips: 4 }, palette: 'newsprint' },
        ...{ layout: 'split', font: 'ibm-plex-serif', cut: { wght: 500 }, text: 'ibm-plex-mono' },
        ...{ finish: 'newsprint', uses: HALL },
      },
    ],
  },
];
