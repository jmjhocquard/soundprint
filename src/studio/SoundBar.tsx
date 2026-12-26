import { Menu } from '@base-ui/react/menu';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import type { ReactNode } from 'react';
import { DEMOS, type DemoId } from '../audio/demos.ts';
import { formatChannels, formatDuration } from '../doc/figures.ts';
import type { Editor, View } from '../editor/editor.ts';
import { setRange } from '../editor/sound.ts';
import { Button } from './controls.tsx';
import { holding } from './holding.ts';
import type { Plates } from './plates.ts';
import type { Session } from './session.ts';
import { Transport } from './Transport.tsx';
import type { TapeSpot } from './throat.ts';
import type { Player } from './usePlayer.ts';

interface SoundBarProps {
  session: Session;
  editor: Editor;
  view: View;
  player: Player;
  plates: Plates;
  spot: TapeSpot;
  /** Playback, on a small screen. A wide window has it in the header. */
  listen: ReactNode;
  /** One thin line on a small screen: what is heard, but nothing to choose the passage with. */
  folded: boolean;
  onOpen(): void;
  onDemo(id: DemoId): void;
}

/** The sound of the document: which it is, and what part of it is drawn. */
export function SoundBar(props: SoundBarProps) {
  const { session, editor, view, player, listen, folded, onOpen, onDemo } = props;
  const { sound: named, range } = view.doc;
  const sound = session.sound(named?.id);
  const state = named && session.soundState(named.id);
  const demo = DEMOS.some(({ id }) => id === named?.id);
  const menu = (
    <Menu.Root>
      <Menu.Trigger className="sound-choice">
        <span className="sound-choice-name" title={named?.name}>
          <span className="unseen">Sound: </span>
          {named?.name ?? 'No sound'}
        </span>
        <CaretDownIcon size={12} />
        {sound && (
          <span className="sound-choice-facts">
            {formatDuration(sound.map.duration)} {formatChannels(sound.map.channels)}
          </span>
        )}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="popup-positioner" sideOffset={4} align="start">
          <Menu.Popup className="popup menu">
            <Menu.Item className="menu-item" onClick={onOpen}>
              <strong>Open an audio file</strong>
              <span>
                WAV, AIFF, MP3, FLAC and others, up to 10 minutes. It stays on this computer.
              </span>
            </Menu.Item>
            <Menu.Group>
              <Menu.GroupLabel className="menu-label">Built-in pieces</Menu.GroupLabel>
              {DEMOS.map(({ id, title, note }) => (
                <Menu.Item key={id} className="menu-item" onClick={() => onDemo(id)}>
                  <strong>{title}</strong>
                  <span>{note}</span>
                </Menu.Item>
              ))}
            </Menu.Group>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
  return (
    <div className="desk-sound" data-folded={folded || undefined} {...holding(editor)}>
      {listen}
      {sound ? (
        <Transport
          lead={
            <>
              {menu}
              {demo && (
                <button type="button" className="text-button strip-own" onClick={onOpen}>
                  Use your own sound
                </button>
              )}
            </>
          }
          {...{ source: sound, range, player }}
          plates={props.plates}
          spot={props.spot}
          folded={folded}
          onRange={({ from, to }) =>
            editor.edit('Change passage', (now) => setRange(now, from, to), 'passage')
          }
        />
      ) : (
        <section className="transport" aria-label="Passage">
          <div className="strip-top">{menu}</div>
          <p className="sound-missing" role="status">
            {!named
              ? 'Open an audio file to draw from it.'
              : state === 'absent'
                ? `This document was drawn from ${named.name}, which is not part of it. Open that file to see its artwork.`
                : state === 'failed'
                  ? `${named.name} could not be prepared.`
                  : `Preparing ${named.name}`}
          </p>
          {state === 'absent' && <Button label="Open the file" onClick={onOpen} />}
          {state === 'failed' && <Button label="Try again" onClick={() => session.retry()} />}
        </section>
      )}
      {player.failed && (
        <p className="transport-note" role="status">
          This browser measured the file but did not play it. Press play to try again.
        </p>
      )}
    </div>
  );
}
