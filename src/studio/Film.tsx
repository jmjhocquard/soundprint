import { Dialog } from '@base-ui/react/dialog';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { formatDuration } from '../doc/figures.ts';
import type { View } from '../editor/editor.ts';
import { type Way, wayFor } from '../output/film.ts';
import { ZipError } from '../output/zip.ts';
import { Button, Choice, Choices, onSinglePress, Toggle } from './controls.tsx';
import { sizeOf } from './Documents.tsx';
import { download } from './download.ts';
import { Pick } from './fields.tsx';
import {
  FILM_LENGTHS,
  FILM_SIZES,
  type FilmChoice,
  filmName,
  filmOf,
  MOST_PICTURES,
  passageOf,
  planOf,
  RATES,
} from './filmFiles.ts';
import { NotReadyError, type Session } from './session.ts';

interface FilmProps {
  session: Session;
  view: View;
  open: boolean;
  onOpen(open: boolean): void;
  /** It was closed while a film was being made, which ends that. */
  onStop(): void;
}

/** Saves the sheet in motion. */
export function Film({ open, onOpen, ...rest }: FilmProps) {
  const close = useRef<HTMLButtonElement>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="shade shade-clear" />
        <Dialog.Popup className="film" initialFocus={close}>
          <Settings {...rest} close={close} onClose={() => onOpen(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const KINDS: readonly { id: FilmChoice['kind']; name: string; hint: string }[] = [
  { id: 'mp4', name: 'MP4', hint: 'For phones, social media and nearly every player.' },
  {
    id: 'webm',
    name: 'WebM',
    hint: 'For websites. Browsers open it, but not every video editor does.',
  },
  { id: 'png', name: 'Frames', hint: 'A ZIP of numbered PNG pictures, for editing software.' },
];

type Said = { tone: 'busy' | 'done' | 'failed'; text: string };
type SettingsProps = Omit<FilmProps, 'open' | 'onOpen'> & {
  close: React.RefObject<HTMLButtonElement | null>;
  onClose(): void;
};

function Settings({ session, view, close, onClose, onStop }: SettingsProps) {
  const { doc } = view;
  const sound = session.sound(doc.sound?.id);
  const passage = passageOf(doc, sound);
  const [chosen, setChosen] = useState<FilmChoice>({
    ...{ kind: 'mp4', shorter: 1080, fps: 30 },
    ...{ seconds: null, sound: true },
  });
  // A sheet without a sound has no length of its own.
  const choice = passage > 0 ? chosen : { ...chosen, seconds: chosen.seconds ?? 6 };
  const change = (part: Partial<FilmChoice>) => setChosen((now) => ({ ...now, ...part }));
  const [said, setSaid] = useState<Said | null>(null);
  /** Undefined while the browser is being asked. */
  const [way, setWay] = useState<Way | null | undefined>(undefined);
  const running = useRef<AbortController | null>(null);
  const stop = useEffectEvent(() => {
    if (!running.current) return;
    running.current.abort();
    onStop();
  });
  useEffect(() => () => stop(), []);

  const plan = planOf(doc, choice, passage);
  const { width, height, fps, frames } = plan;
  const { kind } = choice;
  useEffect(() => {
    if (kind === 'png') return;
    let gone = false;
    setWay(undefined);
    wayFor(kind, { width, height, fps, frames: 1 })
      .catch(() => null)
      .then((found) => {
        if (!gone) setWay(found);
      });
    return () => {
      gone = true;
    };
  }, [kind, width, height, fps]);

  const busy = said?.tone === 'busy';
  const silent = sound !== null && !sound.url && !sound.file;
  const goesAlong = kind !== 'png' && choice.seconds === null;
  const withSound = goesAlong && choice.sound && !silent && way?.audio != null;
  const tooMany = kind === 'png' && frames > MOST_PICTURES;
  const cannot = kind !== 'png' && way === null;

  const save = async () => {
    if (running.current) return;
    const work = new AbortController();
    running.current = work;
    setSaid({ tone: 'busy', text: 'Getting ready' });
    try {
      const name = filmName(doc, kind);
      const file = await filmOf(
        session,
        doc,
        { ...choice, sound: withSound },
        {
          signal: work.signal,
          onStep: (done, all) => {
            if (done % Math.max(1, Math.round(fps / 4)) === 0) {
              setSaid({
                tone: 'busy',
                // In tenths, because each change is read out.
                text: `${Math.floor((10 * done) / all) * 10}% of ${all} frames`,
              });
            }
          },
        },
      );
      work.signal.throwIfAborted();
      download(file, name);
      setSaid({ tone: 'done', text: `Saved ${name}, ${sizeOf(file.size)}.` });
    } catch (error) {
      if (work.signal.aborted) setSaid({ tone: 'done', text: 'Stopped. Nothing was saved.' });
      else {
        const known = error instanceof NotReadyError || error instanceof ZipError;
        const text = known
          ? error.message
          : 'The film could not be made. Try a smaller size, or save frames.';
        setSaid({ tone: 'failed', text });
      }
    } finally {
      running.current = null;
    }
  };

  const facts = [
    `${width} × ${height}`,
    `${frames} ${frames === 1 ? 'frame' : 'frames'}`,
    formatDuration(frames / fps),
    ...(kind === 'png' ? [] : [withSound ? 'with sound' : 'silent']),
  ].join(', ');
  return (
    <>
      <div className="film-top">
        <Dialog.Title className="browser-title">Save in motion</Dialog.Title>
        <Button ref={close} bare label="Close" icon={<XIcon size={16} />} onClick={onClose} />
      </div>
      <div className="film-body">
        <Choices disabled={busy}>
          <Choice<FilmChoice['kind']>
            label="File"
            value={kind}
            options={KINDS}
            onChange={(id) => change({ kind: id })}
          />
          <p className="quiet">{KINDS.find(({ id }) => id === kind)?.hint}</p>
          <Pick<string>
            label="Length"
            value={choice.seconds === null ? 'sound' : String(choice.seconds)}
            groups={[
              {
                options: [
                  ...(passage > 0
                    ? [{ id: 'sound', name: `As long as the sound, ${formatDuration(passage)}` }]
                    : []),
                  ...FILM_LENGTHS.map((seconds) => ({
                    id: String(seconds),
                    name: `${seconds} seconds`,
                  })),
                ],
              },
            ]}
            onChange={(id) => change({ seconds: id === 'sound' ? null : Number(id) })}
          />
          <Pick<string>
            label="Size"
            value={String(choice.shorter)}
            groups={[
              {
                options: FILM_SIZES.map((shorter) => {
                  const size = planOf(doc, { ...choice, shorter }, passage);
                  return { id: String(shorter), name: `${size.width} × ${size.height}` };
                }),
              },
            ]}
            onChange={(id) => change({ shorter: Number(id) })}
          />
          <Pick<string>
            label="Frames a second"
            value={String(fps)}
            groups={[{ options: RATES.map((rate) => ({ id: String(rate), name: String(rate) })) }]}
            onChange={(id) => change({ fps: Number(id) })}
          />
          {goesAlong && !silent && way?.audio && (
            <Toggle
              label="With sound"
              hint="Puts the passage into the file."
              checked={choice.sound}
              onChange={(on) => change({ sound: on })}
            />
          )}
          {goesAlong && silent && (
            <p className="quiet">
              The film will be silent. Open {sound?.name} again to put its sound into the file.
            </p>
          )}
          {goesAlong && !silent && way?.audio === null && (
            <p className="quiet">This browser cannot put sound into this kind of file.</p>
          )}
          {goesAlong && kind === 'mp4' && withSound && way?.audio === 'opus' && (
            <p className="quiet">
              This browser packs the sound as Opus. Browsers play that. Some other players may stay
              silent.
            </p>
          )}
        </Choices>
      </div>
      <div className="film-foot">
        <p className="film-facts">{facts}</p>
        {busy ? (
          <Button label="Stop" onClick={onSinglePress(() => running.current?.abort())} />
        ) : (
          <Button
            solid
            label={kind === 'png' ? 'Save frames' : `Save ${kind === 'mp4' ? 'MP4' : 'WebM'}`}
            disabled={tooMany || (kind !== 'png' && !way)}
            onClick={onSinglePress(save)}
          />
        )}
        <p
          className="export-status"
          role="status"
          data-tone={cannot || tooMany ? 'failed' : said?.tone}
        >
          {cannot
            ? 'This browser cannot make such a film. Choose another file or a smaller size.'
            : tooMany
              ? `That is more than ${MOST_PICTURES} pictures. Choose a shorter length.`
              : said?.text}
        </p>
      </div>
    </>
  );
}
