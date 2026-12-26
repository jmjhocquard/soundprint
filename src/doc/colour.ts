import type { Blend, Colour, Gradient, Paint, Palette, Stop } from './types.ts';

/** Colours are kept as hex. Mixing and choosing them happens in OKLab and OKLCH. */

export interface Resolved {
  /** Always `#rrggbb` in lowercase. */
  hex: string;
  alpha: number;
}

export type Triple = readonly [number, number, number];

export const isHex = (text: string): boolean => /^#[\da-f]{6}([\da-f]{2})?$/i.test(text);
export const isColour = (text: string): boolean => /^(paper|ink[1-8])$/.test(text) || isHex(text);

export function resolveColour(colour: Colour, palette: Palette): Resolved {
  if (colour === 'paper') return { hex: palette.paper.toLowerCase(), alpha: 1 };
  const slot = /^ink([1-8])$/.exec(colour);
  if (slot) {
    // A smaller palette keeps the picture whole: its inks are taken in turn.
    const { inks } = palette;
    return {
      hex: (inks[(Number(slot[1]) - 1) % inks.length] as string).toLowerCase(),
      alpha: 1,
    };
  }
  return {
    hex: colour.slice(0, 7).toLowerCase(),
    alpha: colour.length === 9 ? Number.parseInt(colour.slice(7), 16) / 255 : 1,
  };
}

export const isGradient = (paint: Paint): paint is Gradient => typeof paint === 'object';

const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16) / 255;
export const toRgb = (hex: string): Triple => [channel(hex, 1), channel(hex, 3), channel(hex, 5)];
export const toHex = (rgb: Triple): string =>
  `#${rgb
    .map((value) =>
      Math.round(Math.max(0, Math.min(1, value)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** Björn Ottosson's OKLab, https://bottosson.github.io/posts/oklab/ */
export function toOklab(hex: string): Triple {
  const [r, g, b] = toRgb(hex).map(linear) as unknown as Triple;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb([L, a, b]: Triple): Triple {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

const inGamut = (rgb: Triple) => rgb.every((value) => value >= -0.0005 && value <= 1.0005);

/** Lightness 0 to 1, chroma from 0 to about 0.37, hue in degrees. */
export function toOklch(hex: string): Triple {
  const [L, a, b] = toOklab(hex);
  const chroma = Math.hypot(a, b);
  const hue = chroma < 0.0005 ? 0 : (Math.atan2(b, a) * 180) / Math.PI;
  return [L, chroma, (hue + 360) % 360];
}

/** Colours a screen cannot show lose chroma, not lightness or hue, until it can. */
export function fromOklch([L, chroma, hue]: Triple): { hex: string; clipped: boolean } {
  const light = Math.max(0, Math.min(1, L));
  const angle = (hue * Math.PI) / 180;
  const at = (c: number) => oklabToRgb([light, c * Math.cos(angle), c * Math.sin(angle)]);
  if (inGamut(at(chroma))) return { hex: toHex(at(chroma)), clipped: false };
  let [low, high] = [0, chroma];
  for (let i = 0; i < 18; i++) {
    const middle = (low + high) / 2;
    if (inGamut(at(middle))) low = middle;
    else high = middle;
  }
  return { hex: toHex(at(low)), clipped: true };
}

/** Between two colours in OKLab, which keeps the steps even and does not go grey or dark. */
export function mix(from: Resolved, to: Resolved, share: number): Resolved {
  const [a, b] = [toOklab(from.hex), toOklab(to.hex)];
  const at = (i: 0 | 1 | 2) => a[i] + (b[i] - a[i]) * share;
  return {
    hex: toHex(oklabToRgb([at(0), at(1), at(2)])),
    alpha: from.alpha + (to.alpha - from.alpha) * share,
  };
}

export interface ResolvedStop extends Resolved {
  at: number;
}

const inOrder = (stops: readonly Stop[], palette: Palette): ResolvedStop[] =>
  stops
    .map(({ at, colour }) => ({
      at: Math.max(0, Math.min(1, at)),
      ...resolveColour(colour, palette),
    }))
    .sort((a, b) => a.at - b.at);

/** The colour of a gradient at a place, 0 to 1. */
export function colourAt(stops: readonly ResolvedStop[], place: number): Resolved {
  const next = stops.findIndex(({ at }) => at >= place);
  if (next === 0) return stops[0] as ResolvedStop;
  if (next < 0) return stops.at(-1) as ResolvedStop;
  const [a, b] = [stops[next - 1] as ResolvedStop, stops[next] as ResolvedStop];
  return mix(a, b, b.at > a.at ? (place - a.at) / (b.at - a.at) : 1);
}

/** Canvas, SVG and PDF all mix in sRGB, so OKLab gradients reach them with stops in between. */
export function expandStops(stops: readonly Stop[], palette: Palette): ResolvedStop[] {
  const sorted = inOrder(stops, palette);
  const out: ResolvedStop[] = [];
  sorted.forEach((stop, i) => {
    const before = sorted[i - 1];
    if (before && stop.at > before.at && (stop.hex !== before.hex || stop.alpha !== before.alpha)) {
      const parts = Math.max(1, Math.ceil((stop.at - before.at) * 12));
      for (let n = 1; n < parts; n++) {
        const share = n / parts;
        out.push({
          at: before.at + (stop.at - before.at) * share,
          ...mix(before, stop, share),
        });
      }
    }
    out.push(stop);
  });
  return out;
}

/** The flat colours a gradient is cut into, first to last. */
export function rampColours(
  stops: readonly Stop[],
  steps: number,
  palette: Palette,
): readonly Resolved[] {
  const sorted = inOrder(stops, palette);
  return Array.from({ length: steps }, (_, i) => colourAt(sorted, steps > 1 ? i / (steps - 1) : 0));
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map(linear) as unknown as Triple;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** Least contrast with the paper that an ink may lose itself to by mixing. */
const LEAST_CONTRAST = 1.3;

/**
 * Transparent inks darken light paper and lighten dark paper. White on orange
 * would come out as orange, so an ink that would vanish prints opaque instead.
 */
export function overprint(ink: string, paper: string): Blend {
  const blend = luminance(paper) > 0.18 ? 'multiply' : 'screen';
  const under = toRgb(paper);
  const printed = toHex(
    toRgb(ink).map((a, i) => {
      const b = under[i] as number;
      return blend === 'multiply' ? a * b : a + b - a * b;
    }) as unknown as Triple,
  );
  const seen = contrast(printed, paper);
  return seen < LEAST_CONTRAST && seen < contrast(ink, paper) ? 'normal' : blend;
}

export function toHsl(hex: string): Triple {
  const [r, g, b] = toRgb(hex);
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
  const light = (most + least) / 2;
  const span = most - least;
  if (span === 0) return [0, 0, light];
  const saturation = span / (1 - Math.abs(2 * light - 1));
  const hue =
    most === r ? ((g - b) / span + 6) % 6 : most === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return [hue * 60, saturation, light];
}

export function fromHsl([hue, saturation, light]: Triple): string {
  const reach = saturation * Math.min(light, 1 - light);
  const at = (n: number) => {
    const k = (n + hue / 30) % 12;
    return light - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return toHex([at(0), at(8), at(4)]);
}
