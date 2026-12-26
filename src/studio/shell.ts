/**
 * How the workspace is arranged. `wide` has a panel on each side of the sheet.
 * On smaller screens one panel is open at a time: `beside` the sheet, or `under` it.
 */
export type Shape = 'wide' | 'beside' | 'under';

/** The same queries are at the end of `desk.css`. */
export const COMPACT = '(max-width: 899px), (max-height: 499px)';
export const BESIDE =
  '(min-width: 640px) and (orientation: landscape), (min-width: 540px) and (max-height: 499px)';

export type Docked = 'presets' | 'settings' | 'layers' | 'sound';
export const DOCKED: readonly Docked[] = ['presets', 'settings', 'layers', 'sound'];
/** What the panel on the left of a wide window can hold. */
export type Side = 'presets' | 'layers';

/** Sizes of the panels. In pixels, but `under` is a share of the height, so that it suits a turned screen. */
export interface Sizes {
  layers: number;
  settings: number;
  beside: number;
  under: number;
}

export const SIZES: Sizes = { layers: 232, settings: 288, beside: 300, under: 0.38 };

export const BOUNDS: Record<keyof Sizes, readonly [number, number]> = {
  layers: [180, 420],
  settings: [264, 520],
  beside: [240, 480],
  under: [0.15, 0.8],
};

/** What the sheet keeps, however large the panels were made. */
const LEAST_STAGE = { wide: 320, beside: 200, under: 120 };
/** The strip of buttons at the edge of a small screen. */
export const DOCK = 64;
/** Header and dock above and below the sheet on a phone. */
const BARS = 114;

export interface Room {
  value: number;
  min: number;
  max: number;
}

export interface Rooms {
  layers: Room;
  settings: Room;
  /** The one panel of a small screen. */
  panel: Room;
}

/** Sizes that fit this window, from the ones somebody chose in this window or in another. */
export function roomsFor(
  shape: Shape,
  { width, height }: { width: number; height: number },
  sizes: Sizes,
  open: { layers: boolean; settings: boolean },
): Rooms {
  const room = (value: number, min: number, max: number): Room => {
    const most = Math.max(min, Math.round(max));
    return { value: Math.round(Math.min(most, Math.max(min, value))), min, max: most };
  };
  const [leastLayers, mostLayers] = BOUNDS.layers;
  const [leastSettings, mostSettings] = BOUNDS.settings;
  const free = width - LEAST_STAGE.wide;
  // The settings come first, and the layers get what is left.
  const settings = room(
    sizes.settings,
    leastSettings,
    Math.min(mostSettings, free - (open.layers ? leastLayers : 0)),
  );
  const layers = room(
    sizes.layers,
    leastLayers,
    Math.min(mostLayers, free - (open.settings ? settings.value : 0)),
  );
  const panel =
    shape === 'under'
      ? room(sizes.under * height, 120, height - BARS - LEAST_STAGE.under)
      : room(
          sizes.beside,
          BOUNDS.beside[0],
          Math.min(BOUNDS.beside[1], width - DOCK - LEAST_STAGE.beside),
        );
  return { layers, settings, panel };
}
