import { type RefObject, useEffect } from 'react';

/** Everything that can have the focus, also what Tab passes over. */
const CONTROLS =
  'button:not(:disabled), input:not(:disabled), textarea, select, a[href], [tabindex]';
/** Parts of the window that stay when what is in them goes. */
const PARTS =
  '.desk-inspector, .desk-side, .desk-sound, .desk-tools, .messages, .header, .desk-stage';

interface Last {
  element: Element;
  /** From the nearest to the farthest. */
  around: readonly Element[];
  /** The controls of the same part of the window, before and after it. */
  before: readonly HTMLElement[];
  after: readonly HTMLElement[];
}

const isSeen = (element: Element) => element.isConnected && element.getClientRects().length > 0;

function lookAt(element: Element, root: Element): Last {
  const around: Element[] = [];
  for (let up = element.parentElement; up && up !== root; up = up.parentElement) around.push(up);
  const all = [...(element.closest(PARTS) ?? root).querySelectorAll<HTMLElement>(CONTROLS)];
  const at = all.indexOf(element as HTMLElement);
  return {
    element,
    around,
    before: all.slice(0, Math.max(0, at)).reverse(),
    after: all.slice(at + 1),
  };
}

/** Where the keyboard goes on once what it was on has gone. */
function nextTo({ element, around, before, after }: Last, root: Element): HTMLElement | null {
  const near = around.find(isSeen) ?? root;
  const left = [after, before].map((all) => all.filter((one) => near.contains(one) && isSeen(one)));
  // In a list the same button of the next row, rather than the next button.
  const alike = left.flatMap((all) => all.find((one) => one.className === element.className) ?? []);
  return (
    alike[0] ??
    left.flat()[0] ??
    near.closest(PARTS)?.querySelector<HTMLElement>('.inspector-title') ??
    root.querySelector<HTMLElement>('.desk-stage')
  );
}

/**
 * Browsers let the focus fall to the page when the thing that has it goes away,
 * as after "Delete" or "Close". From there Tab would begin at the top again.
 */
export function useKeptFocus(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const { current: desk } = root;
    if (!desk) return;
    let last: Last | null = null;
    const enter = ({ target }: FocusEvent) => {
      last = target instanceof Element ? lookAt(target, desk) : null;
    };
    // Whoever clicks beside everything wants nothing to have the focus.
    const press = () => {
      last = null;
    };
    const watch = new MutationObserver(() => {
      if (!last || last.element.isConnected) return;
      const gone = last;
      last = null;
      const { activeElement } = document;
      if (activeElement && activeElement !== document.body) return;
      nextTo(gone, desk)?.focus();
    });
    watch.observe(desk, { childList: true, subtree: true });
    desk.addEventListener('focusin', enter);
    document.addEventListener('pointerdown', press, true);
    return () => {
      watch.disconnect();
      desk.removeEventListener('focusin', enter);
      document.removeEventListener('pointerdown', press, true);
    };
  }, [root]);
}
