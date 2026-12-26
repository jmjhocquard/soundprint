import type { Popover } from '@base-ui/react/popover';
import type { RefObject } from 'react';
import { BESIDE, COMPACT, HEADER, SOUND } from './shell.ts';
import { useMedia } from './useMedia.ts';

/** A wide window: below the sound, which stays in sight and can go on being heard. */
const CLEAR = { top: HEADER + SOUND + 8, right: 8, bottom: 8, left: 8 };
const NONE = { side: 'none', align: 'none', fallbackAxisSide: 'none' } as const;

/**
 * Where a large popup of the settings opens: beside the panel, so that the
 * other settings stay in sight, or over it where there is no room beside.
 */
export function useBeside(gap: number) {
  const compact = useMedia(COMPACT);
  return compact
    ? ({ side: 'top', align: 'center', sideOffset: 6, collisionPadding: 8 } as const)
    : ({ side: 'left', align: 'start', sideOffset: gap, collisionPadding: CLEAR } as const);
}

/**
 * For a popup that changes what the sheet looks like: on a small screen it takes
 * the place of the settings, so that the sheet above or beside it stays in sight.
 */
export function useInPlace(gap: number, row?: RefObject<HTMLElement | null>) {
  const compact = useMedia(COMPACT);
  const beside = useBeside(gap);
  const place: Popover.Positioner.Props = compact
    ? {
        anchor: () => document.querySelector('.desk-inspector'),
        ...({ side: 'bottom', align: 'start', collisionPadding: 0 } as const),
        collisionAvoidance: NONE,
        sideOffset: ({ anchor }) => -anchor.height,
      }
    : { ...beside, ...(row && { anchor: row }) };
  return { compact, place };
}

/** A line without height across the window, `y` from its top. */
const edgeAt = (y: number) => ({ getBoundingClientRect: () => new DOMRect(0, y, innerWidth, 0) });

/**
 * For a popup of the header: on a small screen it covers the panels and not the
 * sheet, from the foot of the window or beside the sheet.
 */
export function useOffSheet(gap: number): Popover.Positioner.Props {
  const compact = useMedia(COMPACT);
  const beside = useMedia(BESIDE);
  if (!compact) return { side: 'bottom', align: 'end', sideOffset: gap };
  const place = {
    ...({ align: 'end', sideOffset: 8, collisionPadding: 8 } as const),
    collisionAvoidance: { side: 'none', align: 'shift' },
  } as const;
  return beside
    ? {
        ...place,
        side: 'bottom',
        anchor: () =>
          edgeAt(document.querySelector('.header')?.getBoundingClientRect().bottom ?? 0),
      }
    : { ...place, side: 'top', anchor: () => edgeAt(innerHeight) };
}

/** Opens a long list where the present choice is, not at its top. */
export function atChosen(list: RefObject<HTMLElement | null>) {
  return () => {
    const one = list.current?.querySelector<HTMLElement>('[role="radio"][data-checked]');
    one?.scrollIntoView({ block: 'center' });
    return one ?? true;
  };
}
