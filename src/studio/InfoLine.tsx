import { useEffect, useState } from 'react';
import { HOLD_MS } from './controls.tsx';
import { useMedia } from './useMedia.ts';

const POINTER = 'Point at a control to see what it does. Double-click a bar to reset it.';
const TOUCH = 'Hold a control to see what it does.';

/**
 * One fixed place that explains whatever is under the pointer or in focus.
 * Screen readers get the same words from the controls themselves.
 */
export function InfoLine() {
  const touch = useMedia('(pointer: coarse)');
  const [hint, setHint] = useState<string | null>(null);
  /** True while a finger rests on a control. Small screens show the line only then. */
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const show = (event: Event) => {
      const { target } = event;
      if (!(target instanceof Element)) return;
      setHint(target.closest<HTMLElement>('[data-hint]')?.dataset.hint ?? null);
    };
    const options = { signal: controller.signal, passive: true };
    document.addEventListener('pointerover', show, options);
    document.addEventListener(
      'focusin',
      (event) => {
        show(event);
        // Where the line is only shown while a finger rests, the keyboard has no other way to it.
        const { target } = event;
        const byKey = target instanceof Element && target.matches(':focus-visible');
        setHeld(byKey && !target.matches('input, textarea') && !!target.closest('[data-hint]'));
      },
      options,
    );
    document.addEventListener('focusout', () => setHeld(false), options);
    let timer = 0;
    const release = () => {
      clearTimeout(timer);
      setHeld(false);
    };
    let reading = false;
    const press = ({ target, pointerType }: PointerEvent) => {
      release();
      reading = false;
      const control = target instanceof Element ? target.closest('[data-hint]') : null;
      if (!control || pointerType === 'mouse') return;
      timer = window.setTimeout(() => {
        // Holding a field is how text gets selected, so that goes on as usual.
        reading = !(target instanceof HTMLInputElement && target.type === 'text');
        setHeld(true);
      }, HOLD_MS);
    };
    // Lifting the finger after reading must not press the control as well.
    const swallow = (event: MouseEvent) => {
      if (!reading) return;
      reading = false;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener('click', swallow, { signal: controller.signal, capture: true });
    document.addEventListener('pointerdown', press, options);
    for (const end of ['pointerup', 'pointercancel']) {
      document.addEventListener(end, release, options);
    }
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);
  return (
    <p className="info" aria-hidden="true" data-held={held && hint !== null}>
      {hint ?? (touch ? TOUCH : POINTER)}
    </p>
  );
}
