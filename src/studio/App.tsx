import { Menu } from '@base-ui/react/menu';
import { Tabs } from '@base-ui/react/tabs';
import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { ArrowUUpRightIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpRight';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/csr/SlidersHorizontal';
import { StackIcon } from '@phosphor-icons/react/dist/csr/Stack';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { DemoId } from '../audio/demos.ts';
import { writeLength } from '../doc/formats.ts';
import { LIMITS } from '../doc/read.ts';
import type { Doc, ImageObject } from '../doc/types.ts';
import * as act from '../editor/actions.ts';
import { boundsOfAll } from '../editor/geometry.ts';
import { newArt, newImage, newShape, newText, newTexture, placeFor } from '../editor/make.ts';
import { emptied } from '../editor/page.ts';
import { selectable } from '../editor/pick.ts';
import type { Preset } from '../editor/presets.ts';
import { setSound } from '../editor/sound.ts';
import { find, insert, isHeld, update } from '../editor/tree.ts';
import { Ask } from './Ask.tsx';
import { COMMANDS, written } from './commands.ts';
import { Button } from './controls.tsx';
import { Dock } from './Dock.tsx';
import { Documents, TROUBLES } from './Documents.tsx';
import { download } from './download.ts';
import { Export } from './Export.tsx';
import { Film } from './Film.tsx';
import {
  AUDIO_FILES,
  DOC_ENDING,
  docFile,
  isAudio,
  isDocFile,
  openFailure,
  readDocFile,
  soundsOf,
  stemOf,
  TooLargeError,
  type Unpacked,
} from './files.ts';
import { Help } from './Help.tsx';
import { areaOf, type Drawable, type Point, type Tool } from './hand.ts';
import { InfoLine } from './InfoLine.tsx';
import { Inspector } from './Inspector.tsx';
import { Wordmark } from './icons.tsx';
import type { Keeper } from './keeper.ts';
import type { Sight } from './keys.ts';
import { Listen } from './Listen.tsx';
import { followLink, type Left, linkTo, putInAddress, readLink } from './links.ts';
import { missingMessage } from './messages.ts';
import { ObjectMenu } from './ObjectMenu.tsx';
import { PresetBrowser } from './PresetBrowser.tsx';
import { Layers } from './panels/Layers.tsx';
import { PresetPanel } from './panels/PresetPanel.tsx';
import { PictureError } from './pictures.ts';
import { Series } from './Series.tsx';
import { SoundBar } from './SoundBar.tsx';
import { Splitter } from './Splitter.tsx';
import { Stage, type StageHandle } from './Stage.tsx';
import {
  type Docked,
  HEADER,
  presetsNeed,
  type Rooms,
  roomsFor,
  SIZES,
  type Side,
  type Sizes,
} from './shell.ts';
import { useLoader } from './sources.ts';
import { openingDoc, type Studio } from './start.ts';
import { AddMenu, draws, Toolbar } from './Toolbar.tsx';
import { TapeSpot } from './throat.ts';
import { useClipboard } from './useClipboard.ts';
import { useFileDrop } from './useFileDrop.ts';
import { canFill, fillScreen, leaveScreen, useScreenLeft } from './useFullScreen.ts';
import { useKeptFocus } from './useKeptFocus.ts';
import { useKeys } from './useKeys.ts';
import { useMedia } from './useMedia.ts';
import { useMotion } from './useMotion.ts';
import { useParts } from './useParts.ts';
import { usePlates } from './usePlates.ts';
import { usePlayer } from './usePlayer.ts';
import { useSaid, type Way } from './useSaid.ts';
import { useShape, useWindow } from './useShape.ts';
import { useSights } from './useSights.ts';
import { useSpoken } from './useSpoken.ts';

/** What a link cannot carry. */
const LEFT: Record<Left, string> = {
  pictures: 'your pictures',
  sound: 'your sound',
  fonts: 'your own fonts',
  series: 'the other sheets of the series',
};

/** What a drag can line up with. */
const SNAPS = [
  ['sheet', 'Sheet and margins'],
  ['guides', 'Guides'],
  ['grid', 'Grid'],
  ['objects', 'Other objects'],
] as const;

const TROUBLE_AT_START = {
  'in-part':
    'Not all of this document could be read, so what is missing was left out. The original is unchanged under Documents, and what you do here is kept beside it.',
  'left-closed':
    'Your last document was left closed, because this page stopped twice while opening it. It is still under Documents.',
  'broken-link': 'That link is damaged and could not be opened.',
  'newer-link': 'That link was made with a newer Soundprint. Reload the page to get it.',
};

export function App({ session, keeper, shelf, came }: Studio) {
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
  /** The height of the export panel, which stands on the foot of a phone. */
  const [exportTall, setExportTall] = useState(0);
  const [browsing, setBrowsing] = useState(false);
  const [listing, setListing] = useState(false);
  const [lining, setLining] = useState(false);
  const [filming, setFilming] = useState(false);
  const [helping, setHelping] = useState(false);
  /** What waits until a person has decided about a document that could not be kept. */
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const keeping = useSyncExternalStore(keeper.subscribe, () => keeper.keeping);
  const [tool, setTool] = useState<Tool>('select');
  /** Whether each press adds to the selection. */
  const [several, setSeveral] = useState(false);
  const [zoom, setZoom] = useState(1);
  const desk = useRef<HTMLElement>(null);
  useKeptFocus(desk);
  useParts();
  const { said, note, alert, hush } = useSaid();
  const { sights, setSights, snapTo } = useSights();
  const [spot] = useState(() => new TapeSpot());
  const [preview, setPreview] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  const shape = useShape();
  const compact = shape !== 'wide';
  const size = useWindow();
  const [need, setNeed] = useState<number>();
  const roomsWith = (sizes: Sizes) =>
    roomsFor(shape, size, sizes, sights.side === 'layers' ? need : presetsNeed(size.height));
  const rooms = roomsWith(sights.sizes);
  /** The height of the upper panel when nobody chose one. */
  const ownUpper = roomsWith({ ...sights.sizes, upper: 0 }).upper.value;
  // On a phone the sheet comes first. A tablet has room for the settings too.
  const start = shape === 'beside' || size.width >= 640 ? 'settings' : 'none';
  const docked = sights.dock ?? start;
  /** Which panels are on the screen. */
  const open: Record<Docked, boolean> = compact
    ? {
        presets: docked === 'presets',
        settings: docked === 'settings',
        layers: docked === 'layers',
        sound: docked === 'sound',
      }
    : {
        presets: sights.layers && sights.side === 'presets',
        settings: sights.settings,
        layers: sights.layers && sights.side === 'layers',
        sound: true,
      };
  /** The panel for presets and layers, whichever of them it shows. */
  const besides = open.presets || open.layers;
  /** What was pressed can go away with a panel. The keyboard needs another place then. */
  const refocus = (next: string) => {
    const { activeElement: held } = document;
    requestAnimationFrame(() => {
      if (held?.isConnected && document.activeElement !== document.body) return;
      document.querySelector<HTMLElement>(next)?.focus();
    });
  };
  const showPanel = (panel: Side | 'settings', on: boolean) => {
    if (compact) setSights((now) => ({ ...now, dock: on ? panel : 'none' }));
    else if (panel === 'settings') setSights((now) => ({ ...now, settings: on }));
    else setSights((now) => ({ ...now, layers: on, side: panel }));
    const side = panel === 'settings' ? 'settings' : 'side';
    refocus(on ? `.desk [data-close="${side}"]` : '.desk-stage');
  };
  /** Gives the sheet the room of the whole column. */
  const closeColumn = () => {
    setSights((now) => ({ ...now, layers: false, settings: false }));
    refocus('.desk-stage');
  };
  const endPreview = () => {
    leaveScreen();
    setPreview(false);
  };
  const toggle = async (what: Sight) => {
    if (what === 'layers' || what === 'settings') return showPanel(what, !open[what]);
    if (what !== 'preview' && what !== 'full') {
      return setSights((now) => ({ ...now, [what]: !now[what] }));
    }
    if (preview && (what === 'preview' || document.fullscreenElement)) return endPreview();
    // Something selected could be changed without being seen.
    setTool('select');
    setWriting(null);
    editor.select([], null);
    setPreview(true);
    if (what === 'full' && !(await fillScreen())) note('This browser does not give up its frame.');
  };
  useScreenLeft(() => setPreview(false));
  const resize = (some: Partial<Sizes>) =>
    setSights((now) => ({ ...now, sizes: { ...now.sizes, ...some } }));
  useEffect(() => {
    if (!preview) return;
    back.current?.focus();
    return () => document.querySelector<HTMLElement>('.desk-stage')?.focus();
  }, [preview]);

  const plates = usePlates(view.doc.palette);
  /** The last preset, and the sheet as it was with nothing but that done to it. */
  const [wore, setWore] = useState<{ id: string; doc: Doc } | null>(null);
  const wearPreset = ({ id, name, apply }: Preset) => {
    setWriting(null);
    const before = editor.doc;
    // Why it was refused is said already.
    if (!editor.edit('Use preset', apply)) return;
    const { doc } = editor;
    if (doc !== before || worn !== id) setWore({ id, doc });
    // On a sheet that had it already there is no step, and an undo would take back something else.
    const way = doc === before ? undefined : { label: 'Undo', doc, run: () => editor.undo() };
    note(`${name} is on the sheet.`, way);
  };
  // An undo takes it off, a redo puts it on again.
  const { states } = editor;
  const at = wore ? states.indexOf(wore.doc) : -1;
  const worn = wore && at >= 0 && at <= states.indexOf(view.doc) ? wore.id : null;
  const { unit } = view.doc.page;
  const length = useCallback((mm: number) => writeLength(mm, unit), [unit]);
  const [words, say] = useSpoken(editor, length);
  const stopped = () => note('Stopped. Nothing was saved.');

  const why = keeping.state === 'failed' ? keeping.why : null;
  useEffect(() => {
    if (why) alert(`This document is not kept. ${TROUBLES[why]}`);
  }, [why, alert]);
  useEffect(() => {
    if (came === 'rescued') note('Your last changes are back.');
    else if (came) alert(TROUBLE_AT_START[came]);
  }, [came, note, alert]);
  useEffect(
    () =>
      keeper.onSplit(() =>
        alert(
          'Another window changed this document too. What you have here goes on as a document of its own, with the same name.',
        ),
      ),
    [keeper, alert],
  );

  useEffect(
    () =>
      editor.onRefusal(() =>
        alert(
          `A sheet holds up to ${LIMITS.objects.toLocaleString('en')} objects, in groups up to ${LIMITS.depth} deep. That would be more, so nothing was changed.`,
        ),
      ),
    [editor, alert],
  );

  /** Hands the document over as a file. False when none could be made. */
  const save = async (): Promise<boolean> => {
    const { doc } = editor;
    const name = `${stemOf(doc)}${DOC_ENDING}`;
    // Those of a series are only fetched when something shows them.
    await session.bring(soundsOf(doc));
    const file = await docFile(
      doc,
      (asset) => session.pictures.file(asset),
      (id) => session.sound(id),
    ).catch((error: unknown) => {
      alert(error instanceof TooLargeError ? error.message : 'The file could not be made.');
      return null;
    });
    if (!file) return false;
    download(file, name);
    note(`Saved ${name}.`);
    return true;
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
        if (opened.notes > 0) alert(TROUBLE_AT_START['in-part']);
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
  // A link opened in this same tab changes only the address, so the page does not load again.
  const follow = useEffectEvent(async () => {
    const { hash } = window.location;
    const link = await readLink(hash);
    if (link === null) return;
    if (typeof link === 'string') return alert(TROUBLE_AT_START[`${link}-link`]);
    await replace(async (force) => {
      if (!force && !(await keeper.flush())) return false;
      followLink(hash);
      return true;
    });
  });
  useEffect(() => {
    const listener = () => void follow();
    window.addEventListener('hashchange', listener);
    return () => window.removeEventListener('hashchange', listener);
  }, []);
  const copyLink = async () => {
    const { doc: linked } = editor;
    const { hash, ...link } = await linkTo(linked);
    if (hash === null) {
      return alert('This sheet is too large for a link. Save it as a file instead.');
    }
    const { origin, pathname } = window.location;
    const left = 'without' in link ? link.without : [];
    const more = left.length ? `, but not ${left.map((one) => LEFT[one]).join(' or ')}` : '';
    try {
      await navigator.clipboard.writeText(origin + pathname + hash);
      note(`Link copied. The whole sheet is in it${more}.`);
    } catch {
      putInAddress(linked, hash, keeper.id);
      note(`The link is in the address bar. The whole sheet is in it${more}.`);
    }
  };
  const startNew = () =>
    replace(async (force) => {
      if (!(await keeper.start(openingDoc(), { force }))) return false;
      arrived();
      return true;
    });

  const openFile = async (file: File) => {
    const unpacked = await readDocFile(file).catch(() => null);
    const again = { label: 'Choose another', run: () => picker.current?.click() };
    if (!unpacked) return alert('That file could not be read.', again);
    const { read } = unpacked;
    if (!read.ok) return alert(openFailure(read.reason), again);
    await replace((force) => unpack(file.name, read, unpacked, force));
  };
  const unpack = async (
    name: string,
    read: Extract<Unpacked['read'], { ok: true }>,
    { pictures, sounds }: Unpacked,
    force: boolean,
  ): Promise<boolean> => {
    if (!force && !(await keeper.flush())) return false;
    await session.pictures.restore(pictures);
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
  const show = async (file: File, instead: string | null = null) => {
    const { id: into } = keeper;
    try {
      const { asset, natural } = await session.pictures.add(file);
      // It was meant for the document that was open.
      if (keeper.id !== into) return;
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
  /** Without a pointer: one of its usual size, in the middle of what is seen. */
  const add = (kind: Drawable) => {
    const at = stage.current?.middle();
    if (!at) return;
    draw(kind, at, at);
    // The words of a text take the keyboard themselves.
    if (kind !== 'text') document.querySelector<HTMLElement>('.desk-stage')?.focus();
  };
  const zoomToSelection = () => {
    const ids = editor.view.selection;
    const box = boundsOfAll(act.seen(editor.doc, editor.shown, ids));
    if (box) stage.current?.look(box);
  };

  const loader = useLoader((source) => {
    const id = source.demo ?? source.key ?? source.id;
    const open = editor.doc.sound;
    // One that is here already is not kept twice.
    const here = !!session.sound(id)?.url;
    if (here) URL.revokeObjectURL(source.url);
    else session.addSound(id, source);
    editor.edit('Change sound', (now) => setSound(now, { id, name: source.name }));
    // The same recording changes nothing, whatever its file is called now.
    say(here && open?.id === id ? `${open.name} is open already.` : `${source.name} is open.`);
    if (source.missing) alert(missingMessage(source.name, source.missing));
    if (source.map.peak === 0) alert('This file is silent, so there is nothing to draw.');
  });
  const openDemo = (id: DemoId) => {
    const known = session.sound(id);
    if (!known) return loader.openDemo(id);
    loader.cancel();
    editor.edit('Change sound', (now) => setSound(now, { id, name: known.name }));
    say(`${known.name} is open.`);
  };
  const { activity } = loader;
  const sound = session.sound(view.doc.sound?.id);
  const player = usePlayer(
    sound?.url ?? null,
    sound?.map.duration ?? 0,
    view.doc.range,
    sights.hearing,
  );
  const [gliding, setGliding] = useState(false);
  const calm = useMedia('(prefers-reduced-motion: reduce)');
  useMotion(player.playing && sights.moves && !calm, session, player, stage);

  /** Takes files as tracks while the series is open. */
  const tracks = useRef<((files: readonly File[]) => void) | null>(null);
  const over = useFileDrop((files) => {
    const [file] = files;
    if (lining) tracks.current?.(files);
    else if (isDocFile(file)) openFile(file);
    else if (file.type.startsWith('image/')) {
      if (preview) alert('Close the preview to put a picture on the sheet.');
      else show(file);
    } else if (isAudio(file)) loader.openFile(file);
    else {
      alert(
        'That file is not a sound, a picture or a Soundprint document. MP3, WAV, FLAC, M4A and OGG hold sounds.',
        { label: 'Choose a sound', run: chooseSound },
      );
    }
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
    place: () => {
      if (!draws(tool)) return false;
      add(tool);
      return true;
    },
    pan: (x, y) => {
      // Elsewhere the arrows scroll the page, which a small window needs.
      if (!document.activeElement?.closest('.desk-stage')) return false;
      stage.current?.pan(x, y);
      return true;
    },
    singles: () => sights.singles,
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
    help: () => setHelping(true),
  });
  const clipboard = useClipboard({
    editor,
    previewing: () => preview,
    onWords: (text) => {
      const { doc } = editor;
      const { width, height, margin } = doc.page;
      const object = newText(doc, margin, height / 2, {
        text: text.trim().slice(0, LIMITS.text),
        width: width - margin * 2,
      });
      editor.put('Paste', { doc: insert(doc, [object]), ids: [object.id] });
    },
    onPicture: (file) => show(file),
    onRefused: note,
  });

  const chooseSound = () => tape.current?.click();
  const tools = (
    <Toolbar
      {...{ tool, onTool: setTool, onAdd: add, upright: !compact }}
      onPicture={() => choosePicture(null)}
      onTexture={addTexture}
    />
  );
  const listen = sound && (
    <Listen
      {...{ player, moves: sights.moves, hearing: sights.hearing }}
      duration={sound.map.duration}
      canMove={!calm}
      onMoves={(moves) => setSights((now) => ({ ...now, moves }))}
      onHearing={(change) =>
        setSights((now) => ({ ...now, hearing: { ...now.hearing, ...change } }))
      }
      onOpen={sound.url ? undefined : chooseSound}
    />
  );
  const { undo, redo } = COMMANDS;
  const { steps } = view;
  const { busy: waiting, trouble } = session;
  return (
    <main
      ref={desk}
      className="desk"
      aria-busy={waiting}
      data-shape={shape}
      data-preview={preview || undefined}
      style={sizesOf(rooms, open)}
    >
      <header className="header">
        <h1>
          <Wordmark />
        </h1>
        <Menu.Root>
          <Menu.Trigger className="sound">
            <span className="header-name" title={view.doc.name}>
              {view.doc.name || 'Untitled'}
            </span>
            {why && (
              <span className="unkept-mark">
                <span aria-hidden="true">!</span>
                <span className="unseen">, not kept</span>
              </span>
            )}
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
                <Menu.Item className="menu-item menu-item-plain" onClick={copyLink}>
                  Copy a link
                </Menu.Item>
                <Menu.Separator className="menu-separator" />
                <Menu.Item className="menu-item menu-item-plain" onClick={() => setHelping(true)}>
                  Help and shortcuts
                  <span>?</span>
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
        <Series
          {...{ session, keeper, view }}
          open={lining}
          onOpen={setLining}
          onPick={openKept}
          onStop={note}
          {...{ tracks }}
        />
        <Film {...{ session, view }} open={filming} onOpen={setFilming} onStop={stopped} />
        <Help
          open={helping}
          onOpen={setHelping}
          singles={sights.singles}
          onSingles={(singles) => setSights((now) => ({ ...now, singles }))}
        />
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
            if (file) openFile(file);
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
            if (file) show(file, replacing.current);
          }}
        />
        {compact && <div className="header-tools">{tools}</div>}
        {!compact && listen}
        <PresetBrowser
          {...{ session, shelf }}
          open={browsing}
          onOpen={setBrowsing}
          worn={worn}
          onUse={wearPreset}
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
                    name="Move the view with one finger or the mouse"
                    on={tool === 'pan'}
                    onChange={(on) => setTool(on ? 'pan' : 'select')}
                  />
                  <Check name="Select several at once" on={several} onChange={setSeveral} />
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
                  {!compact && (
                    <>
                      <Check
                        name="Presets panel"
                        on={open.presets}
                        onChange={(on) => showPanel('presets', on)}
                      />
                      <Check
                        name="Layers panel"
                        keys="Shift+L"
                        on={open.layers}
                        onChange={() => toggle('layers')}
                      />
                      <Check
                        name="Settings panel"
                        keys="Shift+I"
                        on={open.settings}
                        onChange={() => toggle('settings')}
                      />
                      <Menu.Separator className="menu-separator" />
                    </>
                  )}
                  <Menu.Item
                    className="menu-item menu-item-plain"
                    onClick={() => toggle('preview')}
                  >
                    Preview
                    <span>P</span>
                  </Menu.Item>
                  {canFill() && (
                    <Menu.Item className="menu-item menu-item-plain" onClick={() => toggle('full')}>
                      Full screen
                      <span>{written('Shift+F')}</span>
                    </Menu.Item>
                  )}
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
          <Export
            {...{ session, view }}
            open={exporting}
            onOpen={setExporting}
            onTall={setExportTall}
            onEnd={(text, failed) => (failed ? alert(text) : note(text))}
            onFilm={() => {
              setExporting(false);
              setFilming(true);
            }}
          />
        </div>
      </header>
      <input
        ref={tape}
        type="file"
        hidden
        accept={AUDIO_FILES}
        aria-label="Audio file"
        onChange={({ target }) => {
          const [file] = target.files ?? [];
          target.value = '';
          if (file) loader.openFile(file);
        }}
      />
      <SoundBar
        {...{ session, editor, view, player, plates, spot }}
        listen={compact && listen}
        folded={compact && !open.sound}
        onOpen={chooseSound}
        onDemo={openDemo}
      />
      {!compact && <div className="desk-tools">{tools}</div>}
      <ObjectMenu {...{ editor, clipboard }} onOpen={() => stage.current?.cancel()}>
        <div className="desk-middle">
          <Stage
            ref={stage}
            {...{ editor, view, length, writing, several }}
            pictures={session.pictures.get}
            {...{ tool, gliding }}
            snapTo={snapTo}
            aids={sights.guides}
            rulers={sights.rulers}
            clean={preview}
            small={compact}
            covered={shape === 'under' && exportTall > 0 ? exportTall + 16 : 0}
            spot={shape === 'beside' ? null : spot}
            onGuide={() => setSights((now) => (now.guides ? now : { ...now, guides: true }))}
            onDraw={draw}
            onEnter={enter}
            onZoom={setZoom}
            onWritten={doneWriting}
          >
            {/* Two parts that never change what they are, so that a note does not interrupt. */}
            <div className="messages" data-over>
              <div role="alert">
                {trouble && (
                  <div className="message message-alert">
                    <p>{trouble.text}</p>
                    {trouble.again && <Button label="Try again" onClick={() => session.retry()} />}
                  </div>
                )}
                {activity.state === 'failed' && (
                  <div className="message message-alert">
                    <p>
                      {activity.name}: {activity.message}
                    </p>
                    <Button label="Choose another" onClick={chooseSound} />
                    <Button
                      bare
                      label="Close"
                      icon={<XIcon size={16} />}
                      onClick={loader.dismiss}
                    />
                  </div>
                )}
                {said?.tone === 'alert' && (
                  <Message {...said} now={view.doc} alert onClose={hush} />
                )}
              </div>
              <div role="status">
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
                {said?.tone === 'note' && <Message {...said} now={view.doc} onClose={hush} />}
              </div>
            </div>
            {!compact && !preview && <InfoLine />}
            {!compact && !preview && !(besides && open.settings) && (
              <div className="bring-back" data-over>
                {!besides && (
                  <Button
                    label="Show presets and layers"
                    bare
                    icon={<StackIcon size={18} />}
                    onClick={() => showPanel(sights.side, true)}
                  />
                )}
                {!open.settings && (
                  <Button
                    label="Show settings"
                    bare
                    icon={<SlidersHorizontalIcon size={18} />}
                    onClick={() => showPanel('settings', true)}
                  />
                )}
              </div>
            )}
            {preview && (
              <div className="preview-end" data-over>
                <button ref={back} type="button" className="button" onClick={endPreview}>
                  Back to editing
                </button>
              </div>
            )}
          </Stage>
        </div>
      </ObjectMenu>
      <div className="desk-column">
        <ObjectMenu {...{ editor, clipboard }} disabled={open.presets}>
          <aside
            className="desk-side"
            aria-label={open.presets ? 'Presets' : 'Layers'}
            hidden={!besides}
          >
            <Tabs.Root
              className="side-tabs"
              value={open.presets ? 'presets' : 'layers'}
              onValueChange={(side: Side) => showPanel(side, true)}
            >
              <div className="panel-top">
                {compact ? (
                  <h2 className="inspector-title" tabIndex={-1}>
                    {open.presets ? 'Presets' : 'Layers'}
                  </h2>
                ) : (
                  <>
                    <Tabs.List className="tabs tabs-wide" aria-label="Presets and layers">
                      <Tabs.Tab value="presets" className="tab">
                        Presets
                      </Tabs.Tab>
                      <Tabs.Tab value="layers" className="tab">
                        Layers
                      </Tabs.Tab>
                      <Tabs.Indicator className="tab-ink" />
                    </Tabs.List>
                    <Close
                      panel="side"
                      onClose={() => showPanel(open.presets ? 'presets' : 'layers', false)}
                    />
                  </>
                )}
              </div>
              <SideBody part={open.presets ? 'presets' : 'layers'} tabs={!compact}>
                {open.presets ? (
                  <PresetPanel
                    {...{ session, shelf, view, worn }}
                    ready={!waiting}
                    onUse={wearPreset}
                    onAll={() => setBrowsing(true)}
                  />
                ) : (
                  <Layers
                    {...{ editor, view, several }}
                    open={open.layers}
                    onEnter={enter}
                    onNeed={setNeed}
                  />
                )}
              </SideBody>
            </Tabs.Root>
          </aside>
        </ObjectMenu>
        {!compact && besides && open.settings && (
          <Splitter
            label="Height of the presets and layers"
            side="top"
            {...rooms.upper}
            start={ownUpper}
            onChange={(upper) =>
              resize({ upper: upper === ownUpper ? 0 : upper / (size.height - HEADER) })
            }
            onClose={() => showPanel(sights.side, false)}
          />
        )}
        <Inspector
          {...{ session, view }}
          moment={() => {
            const { from, to } = editor.doc.range;
            return (player.now() - from) / (to - from);
          }}
          onPicture={choosePicture}
          onFilm={() => setFilming(true)}
          hidden={!open.settings}
          end={!compact && <Close panel="settings" onClose={() => showPanel('settings', false)} />}
        />
      </div>
      {!compact && (besides || open.settings) && (
        <Splitter
          label="Width of the panels"
          side="right"
          {...rooms.column}
          start={SIZES.settings}
          onChange={(settings) => resize({ settings })}
          onClose={closeColumn}
        />
      )}
      {compact && docked !== 'none' && docked !== 'sound' && (
        <Splitter
          label={shape === 'under' ? 'Height of the panel' : 'Width of the panel'}
          side={shape === 'under' ? 'bottom' : 'right'}
          {...rooms.panel}
          start={shape === 'under' ? SIZES.under * window.innerHeight : SIZES.beside}
          onChange={(size) =>
            resize(shape === 'under' ? { under: size / window.innerHeight } : { beside: size })
          }
          onClose={() => showPanel(docked, false)}
        />
      )}
      {compact && (
        <>
          <Dock
            open={docked === 'none' ? null : docked}
            playing={player.playing}
            onOpen={(panel) => setSights((now) => ({ ...now, dock: panel ?? 'none' }))}
            add={
              <AddMenu onAdd={add} onPicture={() => choosePicture(null)} onTexture={addTexture} />
            }
          />
          <InfoLine />
        </>
      )}
      <p className="unseen" role="log" aria-live="polite">
        {words}
      </p>
      {over && (
        <div className="drop">
          {lining ? 'Drop the tracks of the series' : 'Drop a sound, a picture or a document'}
        </div>
      )}
    </main>
  );
}

/** The room of each panel, for the grid in `desk.css`. A closed one takes none. */
const sizesOf = (rooms: Rooms, open: Record<Docked, boolean>) =>
  ({
    '--column': `${open.presets || open.layers || open.settings ? rooms.column.value : 0}px`,
    '--upper': open.settings ? `${rooms.upper.value}px` : '100%',
    '--panel-size': `${rooms.panel.value}px`,
  }) as React.CSSProperties;

interface MessageProps {
  text: string;
  way?: Way | undefined;
  /** The sheet as it is. */
  now: Doc;
  alert?: boolean;
  onClose(): void;
}

const Message = ({ text, way, now, alert = false, onClose }: MessageProps) => (
  <div className={`message${alert ? ' message-alert' : ''}`}>
    <p>{text}</p>
    {way && (!way.doc || way.doc === now) && (
      <Button
        label={way.label}
        onClick={() => {
          onClose();
          way.run();
        }}
      />
    )}
    <Button bare label="Close" icon={<XIcon size={16} />} onClick={onClose} />
  </div>
);

interface SideProps {
  part: Side;
  /** Whether tabs choose it. On a small screen the dock does. */
  tabs: boolean;
  children: ReactNode;
}

const SideBody = ({ part, tabs, children }: SideProps) =>
  tabs ? (
    <Tabs.Panel key={part} value={part} className="side-body" tabIndex={undefined}>
      {children}
    </Tabs.Panel>
  ) : (
    <div className="side-body">{children}</div>
  );

interface CloseProps {
  panel: 'side' | 'settings';
  onClose(): void;
}

const Close = ({ panel, onClose }: CloseProps) => (
  <button
    type="button"
    className="button button-bare panel-close"
    data-close={panel}
    aria-label={panel === 'side' ? 'Close presets and layers' : 'Close settings'}
    data-hint={`More room for the sheet. The button at this edge brings the panel back, and so does ${written(panel === 'side' ? 'Shift+L' : 'Shift+I')}.`}
    onClick={onClose}
  >
    <XIcon size={14} />
  </button>
);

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
  /** False when there is no file, so that nothing may be given up yet. */
  onSave(): Promise<boolean>;
}

/** Asks before a document that could not be kept is replaced by another. */
const Unkept = ({ leaving, onStay, onSave }: UnkeptProps) => (
  <Ask
    open={leaving !== null}
    title="This document is not kept"
    onStay={onStay}
    ways={
      <>
        <Button
          solid
          label="Save it as a file first"
          onClick={async () => {
            const saved = await onSave();
            onStay();
            if (saved) leaving?.();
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
      </>
    }
  >
    Your last changes could not be written to this browser. They are lost when another document
    takes its place.
  </Ask>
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
