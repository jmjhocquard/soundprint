import { useEffect } from 'react';
import { ALONE } from './keys.ts';

/** The parts of the window, in the order F6 goes through them. */
const PARTS = [
  ...['.header', '.desk-sound', '.desk-tools', '.desk-stage'],
  ...['.desk-side', '.desk-inspector', '.dock'],
];
const STOPS =
  'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), textarea, [tabindex="0"]';

/** F6 goes to the next part of the window, Shift and F6 to the one before it. */
export function useParts(): void {
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const { activeElement: focus } = document;
      if (event.key !== 'F6' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (focus?.closest(ALONE)) return;
      const parts = PARTS.flatMap((part) => {
        const element = document.querySelector<HTMLElement>(`.desk ${part}`);
        return element && element.getClientRects().length > 0 ? [element] : [];
      });
      const at = parts.findIndex((part) => part.contains(focus));
      const way = event.shiftKey ? -1 : 1;
      // From nowhere it begins at the first or the last.
      for (let i = 1; i <= parts.length; i++) {
        const from = at < 0 && way < 0 ? 0 : at;
        const part = parts[(from + way * i + parts.length * 2) % parts.length] as HTMLElement;
        const stop = [part, ...part.querySelectorAll<HTMLElement>(STOPS)].find(
          (one) => one.matches(STOPS) && one.getClientRects().length > 0,
        );
        if (!stop) continue;
        stop.focus();
        event.preventDefault();
        return;
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}
