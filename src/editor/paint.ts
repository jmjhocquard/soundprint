import { colourAt, expandStops, isGradient, resolveColour } from '../doc/colour.ts';
import type { Colour, Gradient, Paint, Palette, Stop } from '../doc/types.ts';

/** Edits to a paint, which is nothing, one colour, or a gradient. */

export type PaintKind = 'none' | 'solid' | 'linear' | 'radial';

export const kindOf = (paint: Paint): PaintKind =>
  paint === 'none' ? 'none' : isGradient(paint) ? paint.type : 'solid';

export const MOST_STOPS = 12;

/** What it is called where there is only room for a few words. */
export function describe(paint: Paint): string {
  if (paint === 'none') return 'None';
  if (isGradient(paint)) return paint.type === 'linear' ? 'Gradient' : 'Round gradient';
  return colourName(paint);
}

export function colourName(colour: Colour): string {
  if (colour === 'paper') return 'Paper';
  const slot = /^ink([1-8])$/.exec(colour);
  if (slot) return slot[1] === '1' ? 'Main ink' : `Ink ${slot[1]}`;
  const { alpha } = resolveColour(colour, { id: '', paper: '#ffffff', inks: ['#000000'] });
  const hex = colour.slice(0, 7).toUpperCase();
  return alpha < 1 ? `${hex}, ${Math.round(alpha * 100)}%` : hex;
}

/** A colour of its own, no longer one of the palette, with an opacity from 0 to 1. */
export function withAlpha(hex: string, alpha: number): Colour {
  const part = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
  const own = hex.slice(0, 7).toLowerCase();
  return part === 255 ? own : own + part.toString(16).padStart(2, '0');
}

/** The colour a person means when a gradient or nothing becomes one colour. */
export const solidOf = (paint: Paint): Colour =>
  paint === 'none' ? 'ink1' : isGradient(paint) ? (sorted(paint.stops)[0] as Stop).colour : paint;

export function toKind(paint: Paint, kind: PaintKind, palette: Palette): Paint {
  if (kind === kindOf(paint)) return paint;
  if (kind === 'none') return 'none';
  if (kind === 'solid') return solidOf(paint);
  if (isGradient(paint)) return { ...paint, type: kind };
  const from = solidOf(paint);
  const other = palette.inks.map((_, i) => `ink${i + 1}`).find((ink) => ink !== from);
  return {
    type: kind,
    angle: 90,
    stops: [
      { at: 0, colour: from },
      { at: 1, colour: other ?? 'paper' },
    ],
  };
}

export const sorted = (stops: readonly Stop[]): Stop[] => [...stops].sort((a, b) => a.at - b.at);

const place = (at: number) => Math.round(Math.max(0, Math.min(1, at)) * 1000) / 1000 + 0;

/** Stops keep their number, so the one that is held stays the one that is held. */
export const setStop = (
  stops: readonly Stop[],
  index: number,
  part: Partial<Stop>,
): readonly Stop[] =>
  stops.map((stop, i) =>
    i === index ? { ...stop, ...part, ...(part.at !== undefined && { at: place(part.at) }) } : stop,
  );

/** A new stop in the widest gap, in the colour that is there already. */
export function addStop(
  stops: readonly Stop[],
  palette: Palette,
): { stops: readonly Stop[]; index: number } {
  if (stops.length >= MOST_STOPS) return { stops, index: stops.length - 1 };
  const all = sorted(stops);
  let [from, widest] = [0, 0];
  const edges = [0, ...all.map(({ at }) => at), 1];
  edges.slice(1).forEach((to, i) => {
    const gap = to - (edges[i] as number);
    if (gap > widest + 1e-9) [from, widest] = [edges[i] as number, gap];
  });
  const at = place(from + widest / 2);
  const resolved = all.map((stop) => ({ at: stop.at, ...resolveColour(stop.colour, palette) }));
  const { hex, alpha } = colourAt(resolved, at);
  const next = sorted([...all, { at, colour: withAlpha(hex, alpha) }]);
  return { stops: next, index: next.findIndex((stop) => stop.at === at) };
}

export const dropStop = (stops: readonly Stop[], index: number): readonly Stop[] =>
  stops.length > 2 ? stops.filter((_, i) => i !== index) : stops;

export const reversed = (stops: readonly Stop[]): Stop[] =>
  [...stops].reverse().map(({ at, colour }) => ({ at: place(1 - at), colour }));

const css = ({ hex, alpha }: { hex: string; alpha: number }) => withAlpha(hex, alpha);

/** For a swatch on the screen. The sheet itself is never drawn with it. */
export function paintCss(paint: Paint, palette: Palette): string {
  if (paint === 'none') return 'transparent';
  if (!isGradient(paint)) return css(resolveColour(paint, palette));
  return gradientCss(paint, palette);
}

export function gradientCss({ type, angle, stops }: Gradient, palette: Palette): string {
  const list = expandStops(stops, palette)
    .map((stop) => `${css(stop)} ${Math.round(stop.at * 1e4) / 100}%`)
    .join(', ');
  return type === 'linear'
    ? `linear-gradient(${angle + 90}deg, ${list}${stops.length === 1 ? `, ${list}` : ''})`
    : `radial-gradient(closest-side, ${list}${stops.length === 1 ? `, ${list}` : ''})`;
}
