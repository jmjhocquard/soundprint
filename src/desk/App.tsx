import { Menu } from '@base-ui/react/menu';
import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { ArrowUUpRightIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpRight';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { writeLength } from '../doc/formats.ts';
import { LIMITS } from '../doc/read.ts';
import type { ImageObject } from '../doc/types.ts';
import * as act from '../editor/actions.ts';
import { boundsOfAll } from '../editor/geometry.ts';
import { newArt, newImage, newShape, newText, newTexture, placeFor } from '../editor/make.ts';
import { selectable } from '../editor/pick.ts';
import { find, insert, isHeld, update } from '../editor/tree.ts';
import { download } from '../render/download.ts';
import { Button } from '../studio/controls.tsx';
import { Wordmark } from '../studio/icons.tsx';
import { useFileDrop } from '../studio/useFileDrop.ts';
import { COMMANDS, written } from './commands.ts';
import { Export } from './Export.tsx';
import { DOC_ENDING, docFile, isDocFile, openFailure, readDocFile, stemOf } from './files.ts';
import { areaOf, type Drawable, type Point, type Tool } from './hand.ts';
import { Inspector } from './Inspector.tsx';
import { ObjectMenu } from './ObjectMenu.tsx';
import { Layers } from './panels/Layers.tsx';
import { PictureError } from './pictures.ts';
import { Stage, type StageHandle } from './Stage.tsx';
import type { Session } from './session.ts';
import { Toolbar } from './Toolbar.tsx';
import { useClipboard } from './useClipboard.ts';
import { useKeys } from './useKeys.ts';
import { useSaid } from './useSaid.ts';

const SNAP = { sheet: true, guides: true, grid: true, objects: true };

export function App({ session }: { session: Session }) {
  const { editor } = session;
  const view = useSyncExternalStore(editor.subscribe, () => editor.view);
  const stage = useRef<StageHandle>(null);
  const picker = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  /** The picture that the next chosen file takes the place of. */
  const replacing = useRef<string | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [tool, setTool] = useState<Tool>('select');
  const [zoom, setZoom] = useState(1);
  const { said, note, alert, hush } = useSaid();

  const { unit } = view.doc.page;
  const length = useCallback((mm: number) => writeLength(mm, unit), [unit]);

  const save = async () => {
    const name = `${stemOf(editor.doc)}${DOC_ENDING}`;
    download(await docFile(editor.doc, (asset) => session.pictures.file(asset)), name);
    note(`Saved ${name}.`);
  };
  const open = async (file: File) => {
    const unpacked = await readDocFile(file).catch(() => null);
    if (!unpacked) return alert('That file could not be read.');
    const { read, pictures } = unpacked;
    if (!read.ok) return alert(openFailure(read.reason));
    // A damaged picture leaves a gap that can be filled again. The rest still opens.
    await Promise.allSettled(
      [...pictures].map(([asset, picture]) => session.pictures.restore(asset, picture)),
    );
    setWriting(null);
    editor.open(read.doc);
    stage.current?.fit();
    const { length: count } = read.notes;
    if (count === 0) note(`Opened ${file.name}.`);
    else {
      const what = count === 1 ? 'One setting was' : `${count} settings were`;
      alert(`Opened ${file.name}. ${what} not valid and had to be replaced.`);
    }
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

  const over = useFileDrop((file) =>
    isDocFile(file)
      ? open(file)
      : file.type.startsWith('image/')
        ? show(file)
        : alert('That file is neither a Soundprint document nor a picture.'),
  );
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
    <main className="desk" aria-busy={waiting}>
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
                <Menu.Item
                  className="menu-item menu-item-plain"
                  onClick={() => picker.current?.click()}
                >
                  Open a document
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
            <Menu.Trigger className="button zoom" aria-label={`Zoom, ${Math.round(zoom * 100)}%`}>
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
            tool={tool}
            snapTo={SNAP}
            aids
            clean={false}
            onDraw={draw}
            onEnter={enter}
            onZoom={setZoom}
            onWritten={doneWriting}
          >
            <div className="messages" data-over role={said?.tone === 'alert' ? 'alert' : 'status'}>
              {said && (
                <div className={`message${said.tone === 'alert' ? ' message-alert' : ''}`}>
                  <p>{said.text}</p>
                  <Button bare label="Close" icon={<XIcon size={16} />} onClick={hush} />
                </div>
              )}
            </div>
          </Stage>
        </div>
      </ObjectMenu>
      <Inspector {...{ session, view }} onPicture={choosePicture} />
      {over && <div className="drop">Drop a picture or a document</div>}
    </main>
  );
}
