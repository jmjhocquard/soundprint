import { useLayoutEffect, useMemo } from 'react';
import type { Palette } from '../doc/types.ts';
import { type Plates, platesOf } from './plates.ts';

/** Lends the whole page the colours of the open sheet. Menus and dialogs lie outside the studio's own element. */
export function usePlates(palette: Palette): Plates {
  const key = [palette.paper, ...palette.inks].join(' ');
  // biome-ignore lint/correctness/useExhaustiveDependencies: the colours are what counts, not the object they come in
  const plates = useMemo(() => platesOf(palette), [key]);
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    const [low, middle, high] = plates.registers;
    const lent = {
      '--paper': plates.paper,
      '--words': plates.words,
      '--accent': plates.accent,
      '--lows': low,
      '--middles': middle,
      '--highs': high,
    };
    for (const [name, value] of Object.entries(lent)) style.setProperty(name, value);
  }, [plates]);
  return plates;
}
