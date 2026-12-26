import { useRef } from 'react';

interface SplitterProps {
  label: string;
  /** Where the panel lies that it makes larger. */
  side: 'left' | 'right' | 'top' | 'bottom';
  /** Size of that panel in pixels. */
  value: number;
  min: number;
  max: number;
  /** What a double click brings back. */
  start: number;
  onChange(value: number): void;
  /** Dragged much smaller than it can be. */
  onClose(): void;
}

const STEP = 16;
/** How far below its least size a panel has to be dragged before it closes. */
const GIVE = 60;

/** The edge between a panel and the sheet. It can be dragged, or moved with the arrow keys. */
export function Splitter(props: SplitterProps) {
  const { label, side, value, min, max, start, onChange, onClose } = props;
  const held = useRef<{ from: number; size: number } | null>(null);
  const dragged = useRef(false);
  const flat = side === 'top' || side === 'bottom';
  const kept = (size: number) => Math.round(Math.min(max, Math.max(min, size)));
  /** One pixel to the right, or down, makes the panel larger or smaller. */
  const way = side === 'left' || side === 'top' ? 1 : -1;
  const [forth, back] = flat ? ['ArrowDown', 'ArrowUp'] : ['ArrowRight', 'ArrowLeft'];
  const [larger, smaller] = way > 0 ? [forth, back] : [back, forth];
  return (
    // biome-ignore lint/a11y/useSemanticElements: a rule cannot be moved, this can.
    <div
      className="splitter"
      data-side={side}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={flat ? 'horizontal' : 'vertical'}
      aria-valuenow={kept(value)}
      aria-valuemin={min}
      aria-valuemax={Math.max(min, Math.round(max))}
      onClick={({ detail }) => {
        // For those who cannot drag, each click goes on to the next of three sizes.
        if (dragged.current || detail !== 1) return;
        const sizes = [start, max, min].map(kept);
        const now = sizes.indexOf(kept(value));
        onChange(sizes.slice(now + 1).find((size) => size !== kept(value)) ?? kept(start));
      }}
      onDoubleClick={() => onChange(start)}
      onKeyDown={(event) => {
        const next = {
          [larger as string]: value + STEP,
          [smaller as string]: value - STEP,
          Home: min,
          End: max,
        }[event.key];
        if (event.key === 'Enter') onClose();
        else if (next === undefined) return;
        else onChange(kept(next));
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragged.current = false;
        held.current = { from: flat ? event.clientY : event.clientX, size: kept(value) };
      }}
      onPointerMove={(event) => {
        if (!held.current) return;
        const { from, size } = held.current;
        const by = ((flat ? event.clientY : event.clientX) - from) * way;
        // A hand that shakes while it clicks does not drag.
        if (!dragged.current && Math.abs(by) < 4) return;
        dragged.current = true;
        const next = size + by;
        if (next < min - GIVE) {
          held.current = null;
          onClose();
        } else onChange(kept(next));
      }}
      onLostPointerCapture={() => {
        held.current = null;
      }}
    />
  );
}
