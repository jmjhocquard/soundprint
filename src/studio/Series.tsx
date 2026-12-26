import { Dialog } from '@base-ui/react/dialog';
import { Menu } from '@base-ui/react/menu';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/csr/ArrowRight';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { type RefObject, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { DEMOS } from '../audio/demos.ts';
import { type DetailField, type Doc, type SeriesSheet, VARIES } from '../doc/types.ts';
import { paramsOf } from '../editor/artwork.ts';
import type { View } from '../editor/editor.ts';
import {
  addSounds,
  addVersion,
  detailsShown,
  MOST_SHEETS,
  moveSheet,
  removeSheet,
  setHeld,
  setSheetDetail,
  setVary,
  sheetMaker,
  sheetsOf,
  turnSheet,
} from '../editor/series.ts';
import { walk } from '../editor/tree.ts';
import { toPdf } from '../output/pdf.ts';
import { toPng } from '../output/png.ts';
import { ZipError } from '../output/zip.ts';
import { StoreError } from '../storage/store.ts';
import { Button, onSinglePress, Toggle } from './controls.tsx';
import { sizeOf, TROUBLES } from './Documents.tsx';
import { download } from './download.ts';
import { Pick } from './fields.tsx';
import { exportFailure, FILE_KINDS, type FileKind, pngChoices, stemOf } from './files.ts';
import type { Keeper } from './keeper.ts';
import { Item } from './MenuItem.tsx';
import { SheetSample } from './SheetSample.tsx';
import { contactScene, keepSheets, type Progress, seriesZip } from './seriesFiles.ts';
import { NotReadyError, type Session } from './session.ts';
import { COMPACT } from './shell.ts';
import { useMedia } from './useMedia.ts';
import { useTracks } from './useTracks.ts';

interface SeriesProps {
  session: Session;
  keeper: Keeper;
  view: View;
  open: boolean;
  onOpen(open: boolean): void;
  /** Opens a kept document in the place of this one. */
  onPick(id: string): void;
  /** It was closed while files were being made, which ends that. */
  /** What became of the work that was still going on when this was closed. */
  onStop(says: string): void;
  /** Is given what takes files that are dropped on the page. */
  tracks: RefObject<((files: readonly File[]) => void) | null>;
}

/** Several sheets from one pattern: an album, or one track drawn several ways. */
export function Series({ open, onOpen, tracks: dropped, ...rest }: SeriesProps) {
  const close = useRef<HTMLButtonElement>(null);
  // Out here, so that files go on being measured while the dialog is closed.
  const tracks = useTracks(rest.session, rest.keeper);
  useImperativeHandle(dropped, () => tracks.add);
  return (
    <Dialog.Root open={open} onOpenChange={onOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="shade" />
        <Dialog.Popup
          className="browser series"
          data-alone={sheetsOf(rest.view.doc).length < 2 || undefined}
          initialFocus={close}
        >
          <Board {...rest} tracks={tracks} close={close} onClose={() => onOpen(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type BoardProps = Omit<SeriesProps, 'open' | 'onOpen' | 'tracks'> & {
  tracks: ReturnType<typeof useTracks>;
  close: React.RefObject<HTMLButtonElement | null>;
  onClose(): void;
};

type Said = { tone: 'busy' | 'done' | 'failed'; text: string; after?: Doc | null };
type Part = 'back' | 'on' | 'more';

function Board(props: BoardProps) {
  const { session, keeper, view, tracks, close, onClose, onPick, onStop } = props;
  const { editor } = session;
  const { doc, shown } = view;
  const [make] = useState(sheetMaker);
  const [said, setSaid] = useState<Said | null>(null);
  const [kind, setKind] = useState('pdf');
  const [bleed, setBleed] = useState(true);
  const running = useRef<AbortController | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [aim, setAim] = useState<{ id: string; part: Part } | null>(null);
  const [looked, setLooked] = useState<ReadonlySet<string>>(new Set());
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const sheets = sheetsOf(doc);
  const vary = doc.series?.vary ?? [];
  const fields = useMemo(() => detailsShown(doc), [doc]);
  const { page } = doc;
  const withBleed = bleed && page.bleed > 0;
  const sizes = pngChoices(shown.scene, page.unit, withBleed);
  const busy = said?.tone === 'busy';

  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      running.current?.abort();
    };
  }, []);
  /** Once this is closed, the end of the work is told on the sheet. */
  const tell = (end: Said) => {
    if (closed.current) onStop(end.text);
    else setSaid(end);
  };

  // One after another. What is still not here then has to come from the person.
  const ids = [...new Set(sheets.map(({ sound }) => sound.id))].join(' ');
  useEffect(() => {
    let gone = false;
    (async () => {
      for (const id of ids.split(' ')) {
        if (gone) return;
        await session.bring([id]);
        setLooked((now) => (now.has(id) ? now : new Set([...now, id])));
      }
    })();
    return () => {
      gone = true;
    };
  }, [session, ids]);

  // The button that was pressed has moved along with its sheet, or has gone.
  useEffect(() => {
    if (!aim) return;
    const wait = setTimeout(() => {
      const card = list.current?.querySelector(`[data-sheet="${CSS.escape(aim.id)}"]`);
      const wanted = card?.querySelector<HTMLElement>(`.series-${aim.part}`);
      (wanted ?? close.current)?.focus();
      setAim(null);
    }, 60);
    return () => clearTimeout(wait);
  }, [aim, close]);

  const change = (label: string, how: (now: Doc) => Doc, text = '', undo = false) => {
    editor.edit(label, how);
    if (!busy) setSaid(text ? { tone: 'done', text, after: undo ? editor.doc : null } : null);
  };
  const move = (sheet: SeriesSheet, by: number, part: Part) => {
    const at = sheets.indexOf(sheet) + by;
    if (at < 0 || at >= sheets.length) return;
    const text = `${make(doc, sheet).name} is now sheet ${at + 1} of ${sheets.length}.`;
    change('Move sheet', (now) => moveSheet(now, sheet.id, by), text);
    setAim({ id: sheet.id, part });
  };
  const drop = (onto: SeriesSheet) => {
    const from = sheets.findIndex(({ id }) => id === dragged);
    const sheet = sheets[from];
    if (sheet && sheet !== onto) move(sheet, sheets.indexOf(onto) - from, 'more');
    setDragged(null);
    setOver(null);
  };
  const remove = (sheet: SeriesSheet) => {
    const at = sheets.indexOf(sheet);
    const next = sheets[at + 1] ?? sheets[at - 1];
    const { name } = make(doc, sheet);
    change('Remove sheet', (now) => removeSheet(now, sheet.id), `${name} was removed.`, true);
    setAim({ id: next?.id ?? '', part: 'more' });
  };

  /** Runs something long that a person can stop. */
  const run = async (what: string, work: (progress: Progress) => Promise<string>) => {
    if (running.current) return;
    const stop = new AbortController();
    running.current = stop;
    const { signal } = stop;
    setSaid({ tone: 'busy', text: what });
    try {
      const text = await work({
        signal,
        onStep: (done, all) => setSaid({ tone: 'busy', text: `${what} ${done + 1} of ${all}` }),
      });
      tell({ tone: 'done', text });
    } catch (error) {
      if (error instanceof PartlyError) tell({ tone: 'failed', text: error.message });
      else if (signal.aborted) tell({ tone: 'done', text: 'Stopped. Nothing was saved.' });
      else tell({ tone: 'failed', text: why(error) });
    } finally {
      running.current = null;
    }
  };
  const saveAll = () =>
    run('Making sheet', async (progress) => {
      const [type, place] = kind.split(' ') as [FileKind, string | undefined];
      const size = sizes[Math.min(sizes.length - 1, Number(place ?? 0))];
      const file = await seriesZip(
        session,
        doc,
        {
          ...{ kind: type, longest: size?.longest ?? 2000, quality: 92, bare: false },
          ...{ bleed: withBleed, marks: withBleed },
        },
        progress,
      );
      progress.signal.throwIfAborted();
      const name = `${stemOf(doc)}-series.zip`;
      download(file, name);
      return `Saved ${name} with ${counted(sheets.length)}, ${sizeOf(file.size)}.`;
    });
  const saveContact = (type: 'pdf' | 'png') =>
    run('Drawing sheet', async (progress) => {
      const scene = await contactScene(session, doc, progress);
      const { signal } = progress;
      const how = { ground: true, bleed: false, pictures: session.pictures.get, signal };
      const file =
        type === 'pdf'
          ? await toPdf(scene, { ...how, marks: false })
          : await toPng(scene, { ...how, longest: 4961 });
      signal.throwIfAborted();
      const name = `${stemOf(doc)}-contact-sheet.${type}`;
      download(file, name);
      return `Saved ${name}, ${sizeOf(file.size)}.`;
    });
  /** Keeps sheets as documents. When that ends early, the error says how many are there. */
  const keep = async (pattern: Doc, progress: Progress) => {
    let kept = 0;
    const count = (now: number) => {
      kept = now;
    };
    return keepSheets(session, keeper, pattern, progress, count).catch((error) => {
      if (kept === 0) throw error;
      const before = `${counted(kept)} had been kept before that, among your documents.`;
      throw new PartlyError(`${progress.signal.aborted ? 'Stopped.' : why(error)} ${before}`);
    });
  };
  const keepAll = () =>
    run('Keeping sheet', async (progress) => {
      await keeper.flush();
      const { length: count } = await keep(doc, progress);
      return `${count === 1 ? 'One sheet is' : `${count} sheets are`} now among your documents. They no longer follow this series.`;
    });
  const openAlone = (sheet: SeriesSheet) =>
    run('Keeping sheet', async (progress) => {
      const alone: Doc = { ...doc, series: { vary, sheets: [sheet] } };
      const [id] = await keep(alone, progress);
      if (id) onPick(id);
      return '';
    });

  const fourWays = ({ id }: SeriesSheet) =>
    change('Draw it four ways', (now) => {
      let next = setVary(setVary(now, 'params', true), 'palette', true);
      for (let i = 0; i < 3; i++) next = addVersion(next, id);
      return next;
    });

  const [only] = sheets;
  /** With one sheet there is nothing yet that could differ. */
  const alone = sheets.length < 2;
  const warnings = tracks.troubles;
  const same = vary.length === 0 && repeats(sheets);
  return (
    <>
      <div className="browser-top">
        <Dialog.Title className="browser-title">Series</Dialog.Title>
        <p className="browser-count" role="status">
          {counted(sheets.length)}
        </p>
        <Menu.Root>
          <Menu.Trigger className="button">
            <span>Add tracks</span>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner className="popup-positioner" sideOffset={4} align="end">
              <Menu.Popup className="popup menu">
                <Item name="Open audio files" onClick={() => picker.current?.click()} />
                <Menu.Separator className="menu-separator" />
                <Menu.Group>
                  <Menu.GroupLabel className="menu-label">Built-in pieces</Menu.GroupLabel>
                  {DEMOS.map(({ id, title }) => (
                    <Item
                      key={id}
                      name={title}
                      onClick={() =>
                        change('Add track', (now) => addSounds(now, [{ id, name: title }]))
                      }
                    />
                  ))}
                </Menu.Group>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.oga,.opus,.flac,.webm,.aif,.aiff,.aifc"
          aria-label="Audio files of the series"
          onChange={({ target }) => {
            const files = [...(target.files ?? [])];
            target.value = '';
            tracks.add(files);
          }}
        />
        <Button ref={close} bare label="Close" icon={<XIcon size={18} />} onClick={onClose} />
      </div>
      {!alone && (
        <aside className="browser-rail series-rail" aria-label="What may differ">
          <p>The open sheet is the pattern. Whatever you change on it changes on all of these.</p>
          <Differ count={vary.length}>
            {VARIES.map(({ id, name, hint }) => (
              <Toggle
                key={id}
                label={name}
                hint={hint}
                checked={vary.includes(id)}
                onChange={(on) => change('Change series', (now) => setVary(now, id, on))}
              />
            ))}
            {vary.includes('params') && (
              <Held
                doc={doc}
                onHold={(id, on) => change('Hold setting', (now) => setHeld(now, id, on))}
              />
            )}
          </Differ>
        </aside>
      )}
      <div className="browser-main series-main">
        {tracks.reading && (
          <div className="series-reading">
            <p role="status">
              Measuring {tracks.reading.number} of {tracks.reading.all}: {tracks.reading.name}
            </p>
            <progress aria-label="This file" value={tracks.reading.progress} max={1} />
            <Button label="Stop" onClick={tracks.cancel} />
          </div>
        )}
        {warnings.length > 0 && (
          <div className="series-trouble" role="alert">
            <ul>
              {warnings.slice(0, 6).map((text) => (
                <li key={text}>{text}</li>
              ))}
              {warnings.length > 6 && <li>And {warnings.length - 6} more files.</li>}
            </ul>
            <Button bare label="Close" icon={<XIcon size={16} />} onClick={tracks.dismiss} />
          </div>
        )}
        {same && (
          <p className="series-note">
            Versions of one track look the same as long as nothing may differ. Turn on “Settings”,
            “Colours” or another choice.
          </p>
        )}
        <ul className="series-list" ref={list} aria-label="Sheets">
          {sheets.map((sheet, i) => (
            <Card
              key={sheet.id}
              {...{ session, sheet, fields }}
              doc={make(doc, sheet)}
              number={i + 1}
              first={i === 0}
              last={i === sheets.length - 1}
              missing={looked.has(sheet.sound.id) && !session.sound(sheet.sound.id)}
              over={over === sheet.id && dragged !== sheet.id}
              onDrag={setDragged}
              onOver={() => dragged && setOver(sheet.id)}
              onDrop={() => drop(sheet)}
              onMove={(by, part) => move(sheet, by, part)}
              onDetail={(field, value) =>
                change('Edit words', (now) => setSheetDetail(now, sheet.id, field, value))
              }
            >
              <Item
                name="Another version"
                disabled={sheets.length >= MOST_SHEETS}
                onClick={() => change('Add version', (now) => addVersion(now, sheet.id))}
              />
              <Item
                name="Draw it differently"
                disabled={vary.length === 0}
                onClick={() => change('Draw differently', (now) => turnSheet(now, sheet.id))}
              />
              {keeper.store && (
                <Item name="Open as its own document" onClick={() => openAlone(sheet)} />
              )}
              <Menu.Separator className="menu-separator" />
              <Item name="Remove" onClick={() => remove(sheet)} />
            </Card>
          ))}
        </ul>
        {alone && (
          <section className="series-start">
            <h3>One design, many sheets</h3>
            <p>
              Give every track of an album a sheet like this one, with its own title. Or see one
              track drawn several ways. What you change on the open sheet changes on all of them.
            </p>
            <Button solid label="Choose the tracks" onClick={() => picker.current?.click()} />
            {only && <Button label="Draw this one four ways" onClick={() => fourWays(only)} />}
            <p className="quiet">
              Files can be dropped here too, up to {MOST_SHEETS}. They are read on this computer and
              sent nowhere.
            </p>
          </section>
        )}
      </div>
      <footer className="series-foot">
        <div className="series-said" role="status" data-tone={said?.tone}>
          {said?.text}
          {/* Once something else was done, it would undo that. */}
          {said?.after === doc && (
            <Button
              label="Undo"
              onClick={() => {
                editor.undo();
                setSaid(null);
              }}
            />
          )}
          {busy && <Button label="Stop" onClick={() => running.current?.abort()} />}
        </div>
        <Menu.Root>
          <Menu.Trigger className="button" disabled={busy || sheets.length === 0}>
            <span>More ways to save</span>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner className="popup-positioner" sideOffset={4} align="end">
              <Menu.Popup className="popup menu">
                <Item name="Contact sheet, PDF" onClick={() => saveContact('pdf')} />
                <Item name="Contact sheet, PNG" onClick={() => saveContact('png')} />
                {keeper.store && (
                  <>
                    <Menu.Separator className="menu-separator" />
                    <Item name="Keep each as a document" onClick={keepAll} />
                  </>
                )}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
        <Pick<string>
          label="Files"
          value={kind}
          groups={[
            {
              options: [
                { id: 'pdf', name: 'PDF' },
                { id: 'svg', name: 'SVG' },
                ...(['png', 'jpeg'] as const).flatMap((type) =>
                  sizes.map(({ width, height }, i) => ({
                    id: `${type} ${i}`,
                    name: `${FILE_KINDS[type].name}, ${width} × ${height}`,
                  })),
                ),
              ],
            },
          ]}
          onChange={setKind}
        />
        {page.bleed > 0 && (
          <Toggle
            label="With bleed"
            hint="Keeps the picture outside the trimmed edge. A PDF gets crop marks as well."
            checked={bleed}
            onChange={setBleed}
          />
        )}
        <Button
          solid
          label="Save all as ZIP"
          disabled={busy || sheets.length === 0}
          onClick={onSinglePress(saveAll)}
        />
      </footer>
    </>
  );
}

/** The switches lie in a fold where they would push the sheets out of sight. */
function Differ({ count, children }: { count: number; children: React.ReactNode }) {
  const compact = useMedia(COMPACT);
  if (!compact) {
    return (
      <>
        <h3>May differ</h3>
        {children}
      </>
    );
  }
  return (
    <details className="steered-more">
      <summary>
        <CaretRightIcon size={11} weight="bold" />
        May differ{count > 0 ? ` (${count})` : ''}
      </summary>
      {children}
    </details>
  );
}

/** Something stopped it when part of it was done. */
class PartlyError extends Error {
  override name = 'PartlyError';
}

const counted = (count: number): string => (count === 1 ? '1 sheet' : `${count} sheets`);

const repeats = (sheets: readonly SeriesSheet[]): boolean =>
  new Set(sheets.map(({ sound }) => sound.id)).size < sheets.length;

function why(error: unknown): string {
  if (error instanceof NotReadyError || error instanceof ZipError) return error.message;
  if (error instanceof StoreError) return TROUBLES[error.why];
  return exportFailure(error);
}

/** Settings of the artwork that do not move with the others. */
function Held({ doc, onHold }: { doc: Doc; onHold(id: string, on: boolean): void }) {
  const art = [...walk(doc.objects)].flatMap(({ object }) =>
    object.kind === 'art' && !object.hidden ? [object] : [],
  )[0];
  if (!art) return null;
  return (
    <>
      <h3>Settings that stay</h3>
      {paramsOf(art.family, art.form).map(({ id, label }) => (
        <Toggle
          key={id}
          label={label}
          hint={`Keeps ${label.toLowerCase()} the same on every sheet.`}
          checked={art.held?.includes(id) ?? false}
          onChange={(on) => onHold(id, on)}
        />
      ))}
    </>
  );
}

interface CardProps {
  session: Session;
  sheet: SeriesSheet;
  /** The sheet as a document. */
  doc: Doc;
  number: number;
  first: boolean;
  last: boolean;
  /** Its sound cannot be had. */
  missing: boolean;
  fields: readonly { id: DetailField; name: string }[];
  over: boolean;
  onDrag(id: string | null): void;
  onOver(): void;
  onDrop(): void;
  onMove(by: number, part: Part): void;
  onDetail(field: DetailField, value: string): void;
  /** What its menu offers. */
  children: React.ReactNode;
}

function Card(props: CardProps) {
  const { session, sheet, doc, number, first, last, missing, fields, over, children } = props;
  const { onDrag, onOver, onDrop, onMove, onDetail } = props;
  const name = `sheet ${number}`;
  return (
    <li
      className="series-card"
      data-sheet={sheet.id}
      data-over={over || undefined}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        onOver();
      }}
      onDrop={(event) => {
        if (event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        onDrop();
      }}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the buttons below do the same for the keyboard */}
      <div
        className="preset-frame"
        draggable
        onDragStart={({ dataTransfer }) => {
          dataTransfer.effectAllowed = 'move';
          dataTransfer.setData('text/plain', doc.name);
          onDrag(sheet.id);
        }}
        onDragEnd={() => onDrag(null)}
      >
        <SheetSample className="preset-sample" session={session} doc={doc} again={missing} />
        <span className="preset-failed">This sheet could not be drawn.</span>
      </div>
      <div className="series-line">
        <span className="series-number">{String(number).padStart(2, '0')}</span>
        <Button
          bare
          className="series-back"
          label={`Move ${name} back`}
          icon={<ArrowLeftIcon size={16} />}
          disabled={first}
          onClick={() => onMove(-1, 'back')}
        />
        <Button
          bare
          className="series-on"
          label={`Move ${name} on`}
          icon={<ArrowRightIcon size={16} />}
          disabled={last}
          onClick={() => onMove(1, 'on')}
        />
        <Menu.Root>
          <Menu.Trigger
            className="button button-bare series-more"
            aria-label={`More for ${name}, ${doc.name}`}
          >
            <DotsThreeIcon size={20} weight="bold" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner className="popup-positioner" sideOffset={4} align="end">
              <Menu.Popup className="popup menu">{children}</Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </div>
      {missing && (
        <p className="series-missing">
          The sound {sheet.sound.name} is not here. Add its file again with “Add tracks”.
        </p>
      )}
      {fields.map(({ id, name: field }) => (
        <Words
          key={id}
          label={`${field} of ${name}`}
          field={field}
          own={sheet.details[id] ?? ''}
          shared={doc.details[id] ?? ''}
          onDone={(value) => onDetail(id, value)}
        />
      ))}
    </li>
  );
}

interface WordsProps {
  label: string;
  field: string;
  own: string;
  /** What it shows when it has nothing of its own. */
  shared: string;
  onDone(value: string): void;
}

/** One detail of one sheet. It is written when it is left, because every change draws the sheet again. */
function Words({ label, field, own, shared, onDone }: WordsProps) {
  const [text, setText] = useState(own);
  useEffect(() => setText(own), [own]);
  const end = () => {
    if (text !== own) onDone(text);
  };
  return (
    <input
      className="series-words"
      aria-label={label}
      data-shared={shared !== '' || undefined}
      placeholder={shared || field}
      value={text}
      maxLength={200}
      spellCheck={false}
      onChange={({ target }) => setText(target.value)}
      onBlur={end}
      onKeyDown={(event) => {
        if (event.key === 'Enter') end();
        if (event.key === 'Escape' && text !== own) {
          // Otherwise the dialog would close as well.
          event.preventDefault();
          event.stopPropagation();
          setText(own);
        }
      }}
    />
  );
}
