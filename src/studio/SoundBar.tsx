import { Menu } from '@base-ui/react/menu';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { DEMOS, type DemoId } from '../audio/demos.ts';
import { formatChannels, formatDuration } from '../doc/figures.ts';
import type { Editor, View } from '../editor/editor.ts';
import { setRange } from '../editor/sound.ts';
import { Button } from './controls.tsx';
import { holding } from './holding.ts';
import type { Plates } from './plates.ts';
import type { Session } from './session.ts';
import { Transport } from './Transport.tsx';
import type { Hearing, Player } from './usePlayer.ts';

const MOVES = {
  can: {
    label: 'Move with the sound',
    hint: 'While the sound plays, the artwork goes along with it. How it moves is set under Motion.',
  },
  calm: {
    label: 'Move with the sound',
    hint: 'This device asks for less motion, so the artwork stays still while the sound plays.',
  },
};

interface SoundBarProps {
  session: Session;
  editor: Editor;
  view: View;
  player: Player;
  plates: Plates;
  hidden: boolean;
  /** Whether the artwork goes along while the sound plays. */
  moves: boolean;
  /** False when the person asked for less motion. */
  canMove: boolean;
  onMoves(on: boolean): void;
  hearing: Hearing;
  onHearing(change: Partial<Hearing>): void;
  onOpen(): void;
  onDemo(id: DemoId): void;
}

/** The sound of the document: which it is, how it goes, and what part of it is drawn. */
export function SoundBar(props: SoundBarProps) {
  const { session, editor, view, player, hidden, onOpen, onDemo } = props;
  const { sound: named, range } = view.doc;
  const sound = session.sound(named?.id);
  const state = named && session.soundState(named.id);
  const menu = (
    <Menu.Root>
      <Menu.Trigger className="sound-choice">
        <span className="sound-choice-name">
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
        <Menu.Positioner className="popup-positioner" side="top" sideOffset={8} align="start">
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
    <div className="desk-sound" hidden={hidden} {...holding(editor)}>
      {sound ? (
        <Transport
          lead={menu}
          {...{ source: sound, range, player }}
          plates={props.plates}
          follow={props.moves}
          canFollow={props.canMove}
          followSays={MOVES[props.canMove ? 'can' : 'calm']}
          onFollow={props.onMoves}
          hearing={props.hearing}
          onHearing={props.onHearing}
          onListen={sound.url ? undefined : onOpen}
          onRange={({ from, to }) =>
            editor.edit('Change passage', (now) => setRange(now, from, to), 'passage')
          }
        />
      ) : (
        <section className="transport" aria-label="Playback and passage">
          {menu}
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
    </div>
  );
}
