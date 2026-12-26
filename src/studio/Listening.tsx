import { Popover } from '@base-ui/react/popover';
import { SpeakerHighIcon } from '@phosphor-icons/react/dist/csr/SpeakerHigh';
import { SpeakerSlashIcon } from '@phosphor-icons/react/dist/csr/SpeakerSlash';
import { useState } from 'react';
import { Fader, Toggle } from './controls.tsx';
import type { Hearing } from './usePlayer.ts';

/** iPhones keep the volume to their own buttons. What a page sets there is ignored. */
function canSetVolume(): boolean {
  const probe = new Audio();
  probe.volume = 0.5;
  return probe.volume === 0.5;
}

interface ListeningProps {
  hearing: Hearing;
  onHearing(change: Partial<Hearing>): void;
}

/** How the sound is heard. None of it changes the sheet. */
export function Listening({ hearing, onHearing }: ListeningProps) {
  const { volume, muted, repeat } = hearing;
  const [settable] = useState(canSetVolume);
  const silent = muted || (settable && volume === 0);
  return (
    <Popover.Root>
      <Popover.Trigger
        className="button button-bare"
        aria-label={silent ? 'Listening, muted' : 'Listening'}
        data-hint="Volume, mute, and whether the passage begins again at its end."
      >
        {silent ? <SpeakerSlashIcon size={18} /> : <SpeakerHighIcon size={18} />}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          className="popup-positioner"
          side="bottom"
          sideOffset={8}
          align="center"
        >
          <Popover.Popup className="popup listening">
            <Popover.Title className="popup-title">Listening</Popover.Title>
            {settable ? (
              <Fader
                label="Volume"
                hint="How loud it is here. It changes nothing in the artwork or in a film."
                value={Math.round(volume * 100)}
                rest={100}
                min={0}
                max={100}
                step={1}
                unit="%"
                onChange={(next) => onHearing({ volume: next / 100, muted: false })}
              />
            ) : (
              <p className="quiet">The volume is set with the buttons of this device.</p>
            )}
            <Toggle
              label="Mute"
              hint="The artwork still moves with the sound."
              checked={muted}
              onChange={(next) => onHearing({ muted: next })}
            />
            <Toggle
              label="Repeat"
              hint="Plays the passage again and again. Otherwise it stops at its end."
              checked={repeat}
              onChange={(next) => onHearing({ repeat: next })}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
