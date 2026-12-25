import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Menu } from '@base-ui/react/menu';
import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { ArrowUUpRightIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpRight';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { DemoId } from '../audio/demos.ts';
import { writeLength } from '../doc/formats.ts';
import { LIMITS } from '../doc/read.ts';
import type { ImageObject } from '../doc/types.ts';
import * as act from '../editor/actions.ts';
import { boundsOfAll } from '../editor/geometry.ts';
import { newArt, newImage, newShape, newText, newTexture, placeFor } from '../editor/make.ts';
import { emptied } from '../editor/page.ts';
import { selectable } from '../editor/pick.ts';
import { setSound } from '../editor/sound.ts';
import { find, insert, isHeld, update } from '../editor/tree.ts';
import { download } from '../render/download.ts';
import { Button } from '../studio/controls.tsx';
import { Wordmark } from '../studio/icons.tsx';
import { useLoader } from '../studio/sources.ts';
import { useFileDrop } from '../studio/useFileDrop.ts';
import { usePlayer } from '../studio/usePlayer.ts';
import { COMMANDS, written } from './commands.ts';
import { Documents, TROUBLES } from './Documents.tsx';
import { Export } from './Export.tsx';
import {
  DOC_ENDING,
  docFile,
  isAudio,
  isDocFile,
  openFailure,
  readDocFile,
  soundsOf,
  stemOf,
  type Unpacked,
} from './files.ts';
import { areaOf, type Drawable, type Point, type Tool } from './hand.ts';
import { Inspector } from './Inspector.tsx';
import type { Keeper } from './keeper.ts';
import type { SIGHT_KEYS } from './keys.ts';
import { ObjectMenu } from './ObjectMenu.tsx';
import { PresetBrowser } from './PresetBrowser.tsx';
import { Layers } from './panels/Layers.tsx';
import { PictureError } from './pictures.ts';
import { Series } from './Series.tsx';
import { SoundBar } from './SoundBar.tsx';
import { Stage, type StageHandle } from './Stage.tsx';
import { openingDoc, type Studio } from './start.ts';
import { Toolbar } from './Toolbar.tsx';
import { useClipboard } from './useClipboard.ts';
import { useKeys } from './useKeys.ts';
import { useSaid } from './useSaid.ts';
import { useSights } from './useSights.ts';

/** What a drag can line up with. */
const SNAPS = [
  ['sheet', 'Sheet and margins'],
  ['guides', 'Guides'],
  ['grid', 'Grid'],
  ['objects', 'Other objects'],
] as const;

export function App({ session, keeper, shelf, rescued }: Studio) {
  const { editor } = session;
  const view = useSyncExternalStore(editor.subscribe, () => editor.view);
  const stage = useRef<StageHandle>(null);
  const picker = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const tape = useRef<HTMLInputElement>(null);
  /** The picture that the next chosen file takes the place of. */
  const replacing = useRef<string | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [listing, setListing] = useState(false);
  const [lining, setLining] = useState(false);
  /** What waits until a person has decided about a document that could not be kept. */
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const keeping = useSyncExternalStore(keeper.subscribe, () => keeper.keeping);
  const [tool, setTool] = useState<Tool>('select');
  const [zoom, setZoom] = useState(1);
  const { said, note, alert, hush } = useSaid();
  const { sights, setSights, snapTo } = useSights();
  const [preview, setPreview] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  const toggle = (what: (typeof SIGHT_KEYS)[number]['id']) => {
    if (what !== 'preview') return setSights((now) => ({ ...now, [what]: !now[what] }));
    // Something selected could be changed without being seen.
    if (!preview) {
      setTool('select');
      setWriting(null);
      editor.select([], null);
    }
    setPreview(!preview);
  };
  useEffect(() => {
    if (!preview) return;
    back.current?.focus();
    return () => document.querySelector<HTMLElement>('.desk-stage')?.focus();
  }, [preview]);

  const { unit } = view.doc.page;
  const length = useCallback((mm: number) => writeLength(mm, unit), [unit]);

  const why = keeping.state === 'failed' ? keeping.why : null;
  useEffect(() => {
    if (why) alert(`This document is not kept. ${TROUBLES[why]}`);
  }, [why, alert]);
  useEffect(() => {
    if (rescued) note('Your last changes are back.');
  }, [rescued, note]);
  useEffect(
    () =>
      keeper.onSplit(() =>
        alert(
          'Another window changed this document too. What you have here goes on as a document of its own, with the same name.',
        ),
      ),
    [keeper, alert],
  );

  const save = async () => {
    const { doc } = editor;
    const name = `${stemOf(doc)}${DOC_ENDING}`;
    // Those of a series are only fetched when something shows them.
    await session.bring(soundsOf(doc));
    const file = await docFile(
      doc,
      (asset) => session.pictures.file(asset),
      (id) => session.sound(id),
    );
    download(file, name);
    note(`Saved ${name}.`);
  };
  /** After another document has taken the place of the open one. */
  const arrived = () => {
    setWriting(null);
    setListing(false);
    setLining(false);
    stage.current?.fit();
  };
  /** Runs something that replaces the open document. If that is not kept, a person decides first. */
  const replace = async (work: (force: boolean) => Promise<boolean>) => {
    // A sound still being read was meant for the document that was open.
    loader.cancel();
    if (await work(false)) return;
    setLeaving(() => () => void work(true));
  };
  const openKept = (id: string) =>
    replace(async (force) => {
      const opened = await keeper.open(id, force);
      if (opened.ok) {
        arrived();
        return true;
      }
      if (opened.why === 'unsaved') return false;
      alert(
        opened.why === 'unreadable'
          ? openFailure(opened.reason)
          : 'That document could not be opened. It may have been removed in another window.',
      );
      return true;
    });
  const startNew = () =>
    replace(async (force) => {
      if (!(await keeper.start(openingDoc(), { force }))) return false;
      arrived();
      return true;
    });

  const open = async (file: File) => {
    const unpacked = await readDocFile(file).catch(() => null);
    if (!unpacked) return alert('That file could not be read.');
    const { read } = unpacked;
    if (!read.ok) return alert(openFailure(read.reason));
    await replace((force) => unpack(file.name, read, unpacked, force));
  };
  const unpack = async (
    name: string,
    read: Extract<Unpacked['read'], { ok: true }>,
    { pictures, sounds }: Unpacked,
    force: boolean,
  ): Promise<boolean> => {
    if (!force && !(await keeper.flush())) return false;
    // A damaged picture leaves a gap that can be filled again. The rest still opens.
    await Promise.allSettled(
      [...pictures].map(([asset, picture]) => session.pictures.restore(asset, picture)),
    );
    for (const [id, sound] of sounds) session.addSound(id, sound);
    if (!(await keeper.start(read.doc, { keep: true, force }))) return false;
    arrived();
    const { length: count } = read.notes;
    if (count === 0) note(`Opened ${name}.`);
    else {
      const what = count === 1 ? 'One setting was' : `${count} settings were`;
      alert(`Opened ${name}. ${what} not valid and had to be replaced.`);
    }
    return true;
  };

  /** Puts a picture on the sheet, or in the place of one that is there. */
  const show = async (file: File) => {
    const instead = replacing.current;
    replacing.current = null;
    try {
      const { asset, natural } = await session.pictures.add(file);
      if (instead !== null && find(editor.doc, instead)?.kind === 'image') {
        editor.edit('Replace picture', (now) =>
          update(now, [instead], (object) => ({ ...(object as ImageObject), asset, natural })),
        );
        return;
      }
      const { doc } = editor;
      const object = newImage(doc, asset, natural);
      editor.put('Add picture', { doc: insert(doc, [object]), ids: [object.id] });
    } catch (error) {
      alert(error instanceof PictureError ? error.message : 'That picture could not be read.');
    }
  };
  const choosePicture = (instead: string | null) => {
    replacing.current = instead;
    gallery.current?.click();
  };
  const addTexture = () => {
    const { doc } = editor;
    const object = newTexture(doc);
    editor.put('Add texture', { doc: insert(doc, [object]), ids: [object.id] });
  };

  const enter = (id: string, leaf?: string) => {
    const { doc } = editor;
    const object = find(doc, id);
    if (!object || isHeld(doc, id)) return;
    if (object.kind === 'group') {
      const first = object.children.find((child) => !isHeld(doc, child.id))?.id;
      const inner = leaf === undefined || leaf === id ? first : selectable(doc, leaf, id);
      editor.select(inner === undefined ? [] : [inner], id);
      return;
    }
    editor.select([id]);
    if (object.kind === 'text') setWriting(id);
  };
  const doneWriting = () => {
    setWriting(null);
    document.querySelector<HTMLElement>('.desk-stage')?.focus({ preventScroll: true });
  };

  const draw = (kind: Drawable, from: Point, to: Point) => {
    const { doc } = editor;
    setTool('select');
    if (kind === 'text') {
      const { left, right, top } = areaOf(from, to);
      // A click starts a line of its own length, a drag gives the width to fill.
      const wide = right - left > 5;
      const object = newText(doc, left, wide ? top : from.y, {
        text: '',
        ...(wide && { width: right - left }),
      });
      editor.put('Add text', { doc: insert(doc, [object]), ids: [object.id] });
      setWriting(object.id);
      return;
    }
    const place = placeFor(doc, kind, from, to);
    const object =
      kind === 'art' ? newArt(doc, 'strata', 'moments', place) : newShape(doc, kind, place);
    editor.put(kind === 'art' ? 'Add artwork' : 'Draw', {
      doc: insert(doc, [object]),
      ids: [object.id],
    });
  };
  const zoomToSelection = () => {
    const ids = editor.view.selection;
    const box = boundsOfAll(act.seen(editor.doc, editor.shown, ids));
    if (box) stage.current?.look(box);
  };

  const loader = useLoader((source) => {
    const id = source.demo ?? source.key ?? source.id;
    // One that is here already is not kept twice.
    if (session.sound(id)?.url) URL.revokeObjectURL(source.url);
    else session.addSound(id, source);
    editor.edit('Change sound', (now) => setSound(now, { id, name: source.name }));
    if (source.map.peak === 0) alert('This file is silent, so there is nothing to draw.');
  });
  const openDemo = (id: DemoId) => {
    const known = session.sound(id);
    if (!known) return loader.openDemo(id);
    loader.cancel();
    editor.edit('Change sound', (now) => setSound(now, { id, name: known.name }));
  };
  const { activity } = loader;
  const sound = session.sound(view.doc.sound?.id);
  const player = usePlayer(sound?.url ?? null, sound?.map.duration ?? 0, view.doc.range);
  const [gliding, setGliding] = useState(false);

  const over = useFileDrop((file) => {
    if (isDocFile(file)) open(file);
    else if (file.type.startsWith('image/')) show(file);
    else if (isAudio(file)) loader.openFile(file);
    else alert('That file is not a sound, a picture or a Soundprint document.');
  });
  useKeys({
    editor,
    busy: () => stage.current?.busy() ?? false,
    cancel: () => stage.current?.cancel(),
    enter,
    leave: () => {
      if (tool === 'select') return false;
      setTool('select');
      return true;
    },
    tool: setTool,
    toggle,
    previewing: () => preview,
    play: () => {
      if (!sound || sound.url) return player.toggle();
      note(`Open ${sound.name} again to hear it. Only what was measured in it is kept.`);
    },
    glide: setGliding,
    moves: () => stage.current?.moves() ?? 0,
    fit: () => stage.current?.fit(),
    zoomBy: (way) => stage.current?.zoomBy(way),
    zoomTo: (share) => stage.current?.zoomTo(share),
    look: zoomToSelection,
    save,
    open: () => picker.current?.click(),
    export: () => setExporting(true),
  });
  useClipboard(
    editor,
    (text) => {
      const { doc } = editor;
      const { width, height, margin } = doc.page;
      const object = newText(doc, margin, height / 2, {
        text: text.trim().slice(0, LIMITS.text),
        width: width - margin * 2,
      });
      editor.put('Paste', { doc: insert(doc, [object]), ids: [object.id] });
    },
    show,
  );

  const { undo, redo } = COMMANDS;
  const { steps, shown } = view;
  const waiting =
    shown.missing.length > 0 ||
    shown.notices.some(
      ({ kind, detail }) =>
        kind === 'font' || (kind === 'sound' && session.soundState(detail) === 'loading'),
    );
  return (
    <main className="desk" aria-busy={waiting} data-preview={preview || undefined}>
      <header className="header">
        <h1>
          <Wordmark />
        </h1>
        <Menu.Root>
          <Menu.Trigger className="sound">
            <span className="header-name">{view.doc.name || 'Untitled'}</span>
            <CaretDownIcon size={12} />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner className="popup-positioner" sideOffset={6} align="start">
              <Menu.Popup className="popup menu">
                <Menu.Group>
                  <Menu.GroupLabel className="menu-label">{SAYS[keeping.state]}</Menu.GroupLabel>
                  <Menu.Item className="menu-item menu-item-plain" onClick={() => setListing(true)}>
                    Documents
                  </Menu.Item>
                  <Menu.Item className="menu-item menu-item-plain" onClick={startNew}>
                    New document
                  </Menu.Item>
                  <Menu.Item className="menu-item menu-item-plain" onClick={() => setLining(true)}>
                    Series
                  </Menu.Item>
                </Menu.Group>
                <Menu.Separator className="menu-separator" />
                <Menu.Item
                  className="menu-item menu-item-plain"
                  onClick={() => editor.edit('Empty the sheet', emptied)}
                >
                  Empty the sheet
                </Menu.Item>
                <Menu.Item
                  className="menu-item menu-item-plain"
                  onClick={() => picker.current?.click()}
                >
                  Open a file
                  <span>{written('Mod+O')}</span>
                </Menu.Item>
                <Menu.Item className="menu-item menu-item-plain" onClick={save}>
                  Save as a file
                  <span>{written('Mod+S')}</span>
                </Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
        {why && (
          <button type="button" className="button header-unkept" onClick={() => setListing(true)}>
            Not kept
          </button>
        )}
        <Documents
          {...{ session, keeper }}
          open={listing}
          onOpen={setListing}
          onPick={openKept}
          onNew={startNew}
          onFile={() => picker.current?.click()}
          onRename={(name) => editor.edit('Rename', (now) => ({ ...now, name }))}
          onGone={() => keeper.start(openingDoc(), { force: true })}
        />
        <Series {...{ session, keeper, view }} open={lining} onOpen={setLining} onPick={openKept} />
        <Unkept leaving={leaving} onStay={() => setLeaving(null)} onSave={save} />
        <input
          ref={picker}
          type="file"
          hidden
          accept=".json,.soundprint,application/json"
          aria-label="Document file"
          onChange={({ target }) => {
            const [file] = target.files ?? [];
            // The same file can be chosen again.
            target.value = '';
            if (file) open(file);
          }}
        />
        <input
          ref={gallery}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          aria-label="Picture file"
          onChange={({ target }) => {
            const [file] = target.files ?? [];
            target.value = '';
            if (file) show(file);
          }}
        />
        <button type="button" className="button" onClick={() => setBrowsing(true)}>
          Presets
        </button>
        <PresetBrowser
          {...{ session, shelf }}
          open={browsing}
          onOpen={setBrowsing}
          onUse={({ name, apply }) => {
            setWriting(null);
            editor.edit('Use preset', apply);
            note(`${name} is on the sheet. Undo brings the last one back.`);
          }}
        />
        <Toolbar
          {...{ tool, onTool: setTool }}
          onPicture={() => choosePicture(null)}
          onTexture={addTexture}
        />
        <div className="header-end">
          <div className="header-steps">
            <Button
              bare
              label={steps.undo ? `Undo ${steps.undo.toLowerCase()}` : 'Undo'}
              icon={<ArrowUUpLeftIcon size={18} />}
              disabled={!undo.can(editor)}
              onClick={() => undo.run(editor)}
            />
            <Button
              bare
              label={steps.redo ? `Redo ${steps.redo.toLowerCase()}` : 'Redo'}
              icon={<ArrowUUpRightIcon size={18} />}
              disabled={!redo.can(editor)}
              onClick={() => redo.run(editor)}
            />
          </div>
          <Menu.Root>
            <Menu.Trigger className="button zoom" aria-label={`View, ${Math.round(zoom * 100)}%`}>
              {Math.round(zoom * 100)}%
              <CaretDownIcon size={10} />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner className="popup-positioner" sideOffset={6} align="end">
                <Menu.Popup className="popup menu menu-narrow">
                  {(
                    [
                      ['Whole sheet', '0', () => stage.current?.fit()],
                      ['Selection', '2', zoomToSelection],
                      ['Actual size', '1', () => stage.current?.zoomTo(1)],
                      ['Closer', '+', () => stage.current?.zoomBy(1)],
                      ['Further away', '-', () => stage.current?.zoomBy(-1)],
                    ] as const
                  ).map(([name, key, run]) => (
                    <Menu.Item key={name} className="menu-item menu-item-plain" onClick={run}>
                      {name}
                      <span>{key}</span>
                    </Menu.Item>
                  ))}
                  <Menu.Separator className="menu-separator" />
                  <Check
                    name="Rulers"
                    keys="Shift+R"
                    on={sights.rulers}
                    onChange={() => toggle('rulers')}
                  />
                  <Check
                    name="Margins, grid and guides"
                    keys="Shift+G"
                    on={sights.guides}
                    onChange={() => toggle('guides')}
                  />
                  <Menu.Separator className="menu-separator" />
                  <Check
                    name="Line up while moving"
                    keys="Shift+S"
                    on={sights.snap}
                    onChange={() => toggle('snap')}
                  />
                  {SNAPS.map(([id, name]) => (
                    <Check
                      key={id}
                      inner
                      name={name}
                      on={sights.snapTo[id]}
                      disabled={!sights.snap}
                      onChange={(on) =>
                        setSights((now) => ({ ...now, snapTo: { ...now.snapTo, [id]: on } }))
                      }
                    />
                  ))}
                  <Menu.Separator className="menu-separator" />
                  <Menu.Item
                    className="menu-item menu-item-plain"
                    onClick={() => toggle('preview')}
                  >
                    Preview
                    <span>P</span>
                  </Menu.Item>
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
          <Export session={session} view={view} open={exporting} onOpen={setExporting} />
        </div>
      </header>
      <ObjectMenu editor={editor}>
        <aside className="desk-side" aria-label="Layers">
          <Layers {...{ editor, view }} onEnter={enter} />
        </aside>
      </ObjectMenu>
      <ObjectMenu editor={editor} onOpen={() => stage.current?.cancel()}>
        <div className="desk-middle">
          <Stage
            ref={stage}
            {...{ editor, view, length, writing }}
            pictures={session.pictures.get}
            {...{ tool, gliding }}
            snapTo={snapTo}
            aids={sights.guides}
            rulers={sights.rulers}
            clean={preview}
            onGuide={() => setSights((now) => (now.guides ? now : { ...now, guides: true }))}
            onDraw={draw}
            onEnter={enter}
            onZoom={setZoom}
            onWritten={doneWriting}
          >
            <div
              className="messages"
              data-over
              role={said?.tone === 'alert' || activity.state === 'failed' ? 'alert' : 'status'}
            >
              {activity.state === 'reading' && (
                <div className="message">
                  <p>
                    {activity.progress > 0 ? 'Measuring' : 'Reading'} {activity.name}
                  </p>
                  <progress
                    aria-label="Measuring"
                    max={1}
                    {...(activity.progress > 0 && { value: activity.progress })}
                  />
                  <Button label="Cancel" onClick={loader.cancel} />
                </div>
              )}
              {activity.state === 'failed' && (
                <div className="message message-alert">
                  <p>
                    {activity.name}: {activity.message}
                  </p>
                  <Button bare label="Close" icon={<XIcon size={16} />} onClick={loader.dismiss} />
                </div>
              )}
              {said && (
                <div className={`message${said.tone === 'alert' ? ' message-alert' : ''}`}>
                  <p>{said.text}</p>
                  <Button bare label="Close" icon={<XIcon size={16} />} onClick={hush} />
                </div>
              )}
            </div>
            {preview && (
              <div className="preview-end" data-over>
                <button
                  ref={back}
                  type="button"
                  className="button"
                  onClick={() => toggle('preview')}
                >
                  Back to editing
                </button>
              </div>
            )}
          </Stage>
        </div>
      </ObjectMenu>
      <input
        ref={tape}
        type="file"
        hidden
        accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.oga,.opus,.flac,.webm"
        aria-label="Audio file"
        onChange={({ target }) => {
          const [file] = target.files ?? [];
          target.value = '';
          if (file) loader.openFile(file);
        }}
      />
      <SoundBar
        {...{ session, editor, view, player }}
        onOpen={() => tape.current?.click()}
        onDemo={openDemo}
      />
      <Inspector {...{ session, view }} onPicture={choosePicture} />
      {over && <div className="drop">Drop a sound, a picture or a document</div>}
    </main>
  );
}

/** How safe the open document is, at the top of its menu. */
const SAYS = {
  untouched: 'Kept once you change something',
  kept: 'Kept in this browser',
  waiting: 'Keeping your changes',
  failed: 'Not kept',
} as const satisfies Record<Keeper['keeping']['state'], string>;

interface UnkeptProps {
  /** What goes on if the document is given up. Null when nobody is asked. */
  leaving: (() => void) | null;
  onStay(): void;
  onSave(): Promise<void>;
}

/** Asks before a document that could not be kept is replaced by another. */
const Unkept = ({ leaving, onStay, onSave }: UnkeptProps) => (
  <AlertDialog.Root open={leaving !== null} onOpenChange={(open) => !open && onStay()}>
    <AlertDialog.Portal>
      <AlertDialog.Backdrop className="shade shade-ask" />
      <AlertDialog.Popup className="ask">
        <AlertDialog.Title className="ask-title">This document is not kept</AlertDialog.Title>
        <AlertDialog.Description>
          Your last changes could not be written to this browser. They are lost when another
          document takes its place.
        </AlertDialog.Description>
        <div className="ask-ways">
          <Button
            solid
            label="Save it as a file first"
            onClick={async () => {
              await onSave();
              onStay();
              leaving?.();
            }}
          />
          <Button
            label="Go on without it"
            onClick={() => {
              onStay();
              leaving?.();
            }}
          />
          <Button label="Stay here" onClick={onStay} />
        </div>
      </AlertDialog.Popup>
    </AlertDialog.Portal>
  </AlertDialog.Root>
);

interface CheckProps {
  name: string;
  keys?: string;
  on: boolean;
  /** Part of the switch above it. */
  inner?: boolean;
  disabled?: boolean;
  onChange(on: boolean): void;
}

const Check = ({ name, keys, on, inner, disabled, onChange }: CheckProps) => (
  <Menu.CheckboxItem
    className="menu-item menu-check"
    data-inner={inner}
    checked={on}
    disabled={disabled ?? false}
    onCheckedChange={onChange}
  >
    <Menu.CheckboxItemIndicator className="menu-tick" keepMounted>
      {on && <CheckIcon size={13} weight="bold" />}
    </Menu.CheckboxItemIndicator>
    {name}
    {keys && <span>{written(keys)}</span>}
  </Menu.CheckboxItem>
);
