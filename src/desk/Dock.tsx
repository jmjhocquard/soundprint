import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/csr/SlidersHorizontal';
import { StackIcon } from '@phosphor-icons/react/dist/csr/Stack';
import { WaveformIcon } from '@phosphor-icons/react/dist/csr/Waveform';
import type { ReactNode } from 'react';
import type { Docked } from './shell.ts';

const PANELS: readonly { id: Docked; name: string; icon: ReactNode }[] = [
  { id: 'settings', name: 'Settings', icon: <SlidersHorizontalIcon size={20} /> },
  { id: 'layers', name: 'Layers', icon: <StackIcon size={20} /> },
  { id: 'sound', name: 'Sound', icon: <WaveformIcon size={20} /> },
];

interface DockProps {
  open: Docked | null;
  playing: boolean;
  onOpen(panel: Docked | null): void;
}

/** On a small screen one panel is open at a time, or none, which leaves the sheet the room. */
export const Dock = ({ open, playing, onOpen }: DockProps) => (
  <nav className="dock" aria-label="Panels">
    {PANELS.map(({ id, name, icon }) => (
      <button
        key={id}
        type="button"
        aria-pressed={open === id}
        data-playing={(id === 'sound' && playing) || undefined}
        onClick={() => onOpen(open === id ? null : id)}
      >
        {icon}
        {name}
        {id === 'sound' && playing && <span className="unseen">, playing</span>}
      </button>
    ))}
  </nav>
);
