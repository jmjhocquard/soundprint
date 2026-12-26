/**
 * How the workspace is arranged. `wide` has all panels in one column at the right of the sheet.
 * On smaller screens one panel is open at a time: `beside` the sheet, or `under` it.
 */
export type Shape = 'wide' | 'beside' | 'under';

/** The same queries are at the end of `desk.css`. */
export const COMPACT = '(max-width: 899px), (max-height: 499px)';
export const BESIDE =
  '(min-width: 640px) and (orientation: landscape), (min-width: 540px) and (max-height: 499px)';

export type Docked = 'presets' | 'settings' | 'layers' | 'sound';
export const DOCKED: readonly Docked[] = ['presets', 'settings', 'layers', 'sound'];
/** What the upper panel of a wide window can hold. */
export type Side = 'presets' | 'layers';

/** Sizes of the panels, in pixels or in shares of the height, which suit any window. */
export interface Sizes {
  /** The width of the column that the panels of a wide window stand in. */
  settings: number;
  /** The share of that column that presets and layers have. 0 until somebody chose one: as much as they need. */
  upper: number;
  beside: number;
  under: number;
}

export const SIZES: Sizes = { settings: 320, upper: 0, beside: 300, under: 0.38 };

export const BOUNDS: Record<keyof Sizes, readonly [number, number]> = {
  upper: [0, 1],
  settings: [264, 520],
  beside: [240, 480],
  under: [0.05, 0.95],
};

/** What the sheet keeps, however large the panels were made. */
const LEAST_STAGE = { wide: 320, beside: 200, under: 120 };
/** The strip of buttons at the edge of a small screen. */
export const DOCK = 64;
/** Header, sound and dock above and below the sheet on a phone. */
const BARS = 162;
/** Above the column of a wide window. */
export const HEADER = 48;
/** The sound under the header of a wide window, as tall as `desk.css` makes it. */
export const SOUND = 100;
/** The tools at the left of a wide window. */
const TOOLS = 48;
/** What is left of either panel in the column. */
const LEAST_PANEL = { upper: 132, settings: 200 };
/** Presets and layers take no more than this share by themselves. */
const MOST_UPPER = 0.46;
/** The tabs and the choice above the presets, and a row of them, as `desk.css` makes them. */
const PRESETS = { above: 93, row: 148 };

/**
 * What the presets need to end under a whole row, and not across its names.
 * Where less than two rows fit, the next one is cut in its picture.
 */
export function presetsNeed(height: number): number {
  const most = MOST_UPPER * (height - HEADER);
  const rows = Math.floor((most - PRESETS.above) / PRESETS.row);
  return rows < 2 ? most : PRESETS.above + rows * PRESETS.row;
}

export interface Room {
  value: number;
  min: number;
  max: number;
}

export interface Rooms {
  /** The width of the column. */
  column: Room;
  /** The height of its upper panel. */
  upper: Room;
  /** The one panel of a small screen. */
  panel: Room;
}

/** Sizes that fit this window, from the ones somebody chose in this window or in another. */
export function roomsFor(
  shape: Shape,
  { width, height }: { width: number; height: number },
  sizes: Sizes,
  /** What would show all that is in the upper panel of the column, in pixels. */
  need = Number.POSITIVE_INFINITY,
): Rooms {
  const room = (value: number, min: number, max: number): Room => {
    const most = Math.max(min, Math.round(max));
    return { value: Math.round(Math.min(most, Math.max(min, value))), min, max: most };
  };
  const [least, most] = BOUNDS.settings;
  const tall = height - HEADER;
  return {
    column: room(sizes.settings, least, Math.min(most, width - TOOLS - LEAST_STAGE.wide)),
    upper: room(
      sizes.upper > 0 ? sizes.upper * tall : Math.min(need, MOST_UPPER * tall),
      LEAST_PANEL.upper,
      tall - LEAST_PANEL.settings,
    ),
    panel:
      shape === 'under'
        ? room(sizes.under * height, 120, height - BARS - LEAST_STAGE.under)
        : room(
            sizes.beside,
            BOUNDS.beside[0],
            Math.min(BOUNDS.beside[1], width - DOCK - LEAST_STAGE.beside),
          ),
  };
}
