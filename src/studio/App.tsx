import { Menu } from '@base-ui/react/menu';
import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { ArrowUUpRightIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpRight';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { CornersInIcon } from '@phosphor-icons/react/dist/csr/CornersIn';
import { CornersOutIcon } from '@phosphor-icons/react/dist/csr/CornersOut';
import { FolderOpenIcon } from '@phosphor-icons/react/dist/csr/FolderOpen';
import { LinkSimpleIcon } from '@phosphor-icons/react/dist/csr/LinkSimple';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { DEMOS } from '../audio/demos.ts';
import { formatChannels, formatDuration, shorten } from '../sheet/figures.ts';
import { loadTypesetter } from '../sheet/fonts.ts';
import { coloursOf, type Settings, sheetSize } from '../sheet/options.ts';
import type { Typesetter } from '../sheet/typesetter.ts';
import { Button } from './controls.tsx';
import { Drawing } from './drawing.ts';
import { ExportMenu } from './ExportMenu.tsx';
import { type Change, Inspector } from './Inspector.tsx';
import { Mark, Wordmark } from './icons.tsx';
import { Library } from './Library.tsx';
import { titleFromFile } from './messages.ts';
import { Stage } from './Stage.tsx';
import {
  applyPreset,
  applyVariation,
  decodeSettings,
  encodeSettings,
  openingSettings,
} from './settings.ts';
import { type Source, useLoader } from './sources.ts';
import { Transport } from './Transport.tsx';
import { useArtwork } from './useArtwork.ts';
import { useFileDrop } from './useFileDrop.ts';
import { useHistory } from './useHistory.ts';
import { useMedia } from './useMedia.ts';
import { usePlayer } from './usePlayer.ts';

/** Buttons and unchosen options act on the space bar. A slider, an open tab or a chosen option does not. */
function usesSpace(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || target === document.body) return false;
  if (target.matches('input[type="range"], [role="tab"][aria-selected="true"], [role="tabpanel"]'))
    return false;
  return !target.matches('[role="radio"][aria-checked="true"]') || !target.closest('.studio');
}

const OPENING_PRESET = 'headland';
const LINK_KEY = '#s=';

type Words = Pick<Settings, 'title' | 'artist' | 'note'>;

function wordsFor(source: Pick<Source, 'kind' | 'demo' | 'name'>): Words {
  const demo = DEMOS.find(({ id }) => id === source.demo);
  if (demo) return { title: demo.title, artist: 'Soundprint demo', note: demo.note };
  return { title: titleFromFile(source.name), artist: '', note: '' };
}

const FIRST = DEMOS[0] as (typeof DEMOS)[number];
const FIRST_WORDS = wordsFor({ kind: 'demo', demo: FIRST.id, name: FIRST.title });

/** `broken` means there is a link, but it does not hold settings. */
function readLink(): { linked: Settings | null; broken: boolean } {
  const { hash } = window.location;
  if (!hash.startsWith(LINK_KEY)) return { linked: null, broken: false };
  const linked = decodeSettings(hash.slice(LINK_KEY.length));
  return { linked, broken: !linked };
}

export function App() {
  const [opened] = useState(readLink);
  const history = useHistory<Settings>(
    opened.linked ?? openingSettings(FIRST_WORDS, OPENING_PRESET),
  );
  const settings = history.value;
  const [holds, setHolds] = useState({ colour: false, type: false });
  const [type, setType] = useState<Typesetter | null>(null);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [follow, setFollow] = useState(true);
  const [alone, setAlone] = useState(false);
  const [notice, setNotice] = useState<string | null>(
    opened.broken ? 'That link is damaged, so this is the opening sheet instead.' : null,
  );
  const [broken, setBroken] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const stacked = useMedia('(max-width: 759px) and (min-height: 501px)');
  const beside = useMedia('(max-height: 500px)');
  const calm = useMedia('(prefers-reduced-motion: reduce)');

  useEffect(() => {
    loadTypesetter().then(setType, () => setBroken(true));
  }, []);

  useEffect(() => {
    const worker = new Drawing();
    setDrawing(worker);
    return () => worker.close();
  }, []);

  const { activity, openFile, openDemo, cancel, dismiss } = useLoader((next) => {
    const before = source ? wordsFor(source) : FIRST_WORDS;
    const words = wordsFor(next);
    history.restart((now) => {
      // Words the person typed stay. Words that came with the last sound go with it.
      const keep = <K extends keyof Words>(key: K) =>
        now[key] === before[key] ? words[key] : now[key];
      return {
        ...now,
        title: keep('title'),
        artist: keep('artist'),
        note: keep('note'),
        range: source ? { from: 0, to: 1 } : now.range,
      };
    });
    setSource(next);
  });

  const openFirst = useEffectEvent(() => openDemo(FIRST.id));
  useEffect(() => {
    openFirst();
  }, []);

  useEffect(() => {
    if (!drawing || !source) return;
    drawing.addSound(source.id, source.map);
    return () => drawing.forget(source.id);
  }, [drawing, source]);

  useEffect(() => {
    if (!source) return;
    return () => URL.revokeObjectURL(source.url);
  }, [source]);

  const { sheet, current, failed } = useArtwork(drawing, source, settings, type);
  const seconds = source?.map.duration ?? 0;
  const player = usePlayer(source?.url ?? null, seconds, settings.range);
  const over = useFileDrop(openFile);

  const change: Change = (patch, key) => history.change((now) => ({ ...now, ...patch }), key);
  const reference = applyVariation(settings, settings.seed);
  const edited =
    settings.form !== reference.form ||
    Object.entries(reference.params).some(([id, value]) => settings.params[id] !== value);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const { target } = event;
    const typing =
      target instanceof HTMLInputElement && (target.type === 'text' || target.type === 'number');
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !typing) {
      const key = event.key.toLowerCase();
      if (key === 'z') event.shiftKey ? history.redo() : history.undo();
      else if (key === 'y') history.redo();
      else return;
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && alone) setAlone(false);
    if (event.key === ' ' && source && !usesSpace(target)) {
      event.preventDefault();
      if (!event.repeat) player.toggle();
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // A link opened in this same tab changes only the address, so the page does not load again.
  const onLink = useEffectEvent(() => {
    const { linked, broken: damaged } = readLink();
    if (linked) history.change(() => linked);
    else if (damaged) setNotice('That link is damaged, so nothing has changed.');
  });
  useEffect(() => {
    const listener = () => onLink();
    window.addEventListener('hashchange', listener);
    return () => window.removeEventListener('hashchange', listener);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const copyLink = async () => {
    window.history.replaceState(null, '', `${LINK_KEY}${encodeSettings(settings)}`);
    try {
      await navigator.clipboard.writeText(window.location.href);
      setNotice('Link copied. It holds the settings and the words, not the sound.');
    } catch {
      setNotice('The link is in the address bar. It holds the settings, not the sound.');
    }
  };

  const startOver = () =>
    history.change(() => openingSettings(source ? wordsFor(source) : FIRST_WORDS, OPENING_PRESET));

  const { width, height } = sheetSize(settings.format, settings.landscape);
  const reading = activity.state === 'reading' ? activity : null;
  const compact = stacked || beside;
  const library = (
    <Library
      source={source}
      settings={settings}
      holds={holds}
      drawing={drawing}
      type={type}
      edited={edited}
      onPreset={(id) => history.change((now) => applyPreset(now, id, holds), 'preset')}
      onVariation={(seed) => history.change((now) => applyVariation(now, seed), 'variation')}
    />
  );

  return (
    <div className="studio" data-alone={alone}>
      <header className="header">
        <h1>{compact ? <Mark size={24} label="Soundprint" /> : <Wordmark />}</h1>
        <Menu.Root>
          <Menu.Trigger className="sound" data-hint="Change the sound.">
            <span className="sound-name">
              {source ? shorten(source.name, 34) : 'Preparing the first sound'}
            </span>
            {source && (
              <span className="sound-facts">
                {formatDuration(source.map.duration)} {formatChannels(source.map.channels)}
              </span>
            )}
            <CaretDownIcon size={14} weight="bold" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner className="popup-positioner" sideOffset={6} align="start">
              <Menu.Popup className="popup menu">
                <Menu.Item className="menu-item" onClick={() => picker.current?.click()}>
                  <strong>Open an audio file</strong>
                  <span>WAV, MP3, FLAC and others, up to 10 minutes</span>
                </Menu.Item>
                <Menu.Group>
                  <Menu.GroupLabel className="menu-label">Built-in pieces</Menu.GroupLabel>
                  {DEMOS.map((demo) => (
                    <Menu.Item
                      key={demo.id}
                      className="menu-item"
                      onClick={() => openDemo(demo.id)}
                    >
                      <strong>{demo.title}</strong>
                      <span>{demo.note}</span>
                    </Menu.Item>
                  ))}
                </Menu.Group>
                {compact && (
                  <>
                    <Menu.Separator className="menu-separator" />
                    <Menu.CheckboxItem
                      className="menu-item menu-item-plain"
                      checked={follow && !calm}
                      disabled={calm}
                      onCheckedChange={setFollow}
                    >
                      Print along while playing
                      <Menu.CheckboxItemIndicator>
                        <CheckIcon size={16} weight="bold" />
                      </Menu.CheckboxItemIndicator>
                    </Menu.CheckboxItem>
                    <Menu.Item className="menu-item menu-item-plain" onClick={copyLink}>
                      Copy settings link
                    </Menu.Item>
                    <Menu.Item className="menu-item menu-item-plain" onClick={startOver}>
                      Start over
                    </Menu.Item>
                  </>
                )}
                <Menu.Separator className="menu-separator" />
                <Menu.LinkItem
                  className="menu-item menu-item-plain"
                  href="https://github.com/jmjhocquard/soundprint"
                  // In this tab it would take the sound and the undo history with it.
                  target="_blank"
                  rel="noopener"
                >
                  Source code on GitHub
                </Menu.LinkItem>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
        <Button
          ref={opener}
          bare={compact}
          label="Open audio"
          hint="The file is read here, in this page. It is never uploaded."
          icon={<FolderOpenIcon size={18} />}
          onClick={() => picker.current?.click()}
        />
        <input
          ref={picker}
          type="file"
          accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.oga,.opus,.flac,.webm"
          hidden
          aria-label="Audio file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Lets the same file be chosen again.
            event.target.value = '';
            if (file) openFile(file);
          }}
        />
        <div className="header-end">
          <Button
            bare
            label="Undo"
            icon={<ArrowUUpLeftIcon size={18} />}
            disabled={!history.canUndo}
            onClick={history.undo}
          />
          <Button
            bare
            label="Redo"
            icon={<ArrowUUpRightIcon size={18} />}
            disabled={!history.canRedo}
            onClick={history.redo}
          />
          {!compact && (
            <>
              <Button
                label="Start over"
                hint="Back to the opening sheet for this sound. Undo brings your work back."
                onClick={startOver}
              />
              <Button
                bare
                label="Copy settings link"
                hint="A link that rebuilds these settings. It holds no sound."
                icon={<LinkSimpleIcon size={18} />}
                onClick={copyLink}
              />
            </>
          )}
          <ExportMenu sheet={sheet} settings={settings} current={current} />
        </div>
      </header>

      {!compact && (
        <aside className="shelf" aria-label="Families and presets">
          {library}
        </aside>
      )}

      <main className="stage" aria-busy={!current && !failed}>
        <Stage
          sheet={sheet}
          ratio={width / height}
          paper={coloursOf(settings).paper}
          player={player}
          range={settings.range}
          seconds={seconds}
          follow={follow && !calm}
          rows={settings.family === 'raster' ? (settings.params.strips ?? 1) : 1}
        />
        <Button
          bare
          className="alone"
          label={alone ? 'Show the controls' : 'Show the sheet alone'}
          icon={alone ? <CornersInIcon size={18} /> : <CornersOutIcon size={18} />}
          pressed={alone}
          onClick={() => setAlone(!alone)}
        />
        {source?.kind === 'demo' && !reading && activity.state === 'idle' && !notice && (
          <p className="stage-note">
            This is {source.name}, a built-in piece.{' '}
            <button type="button" className="text-button" onClick={() => picker.current?.click()}>
              Open your own audio
            </button>{' '}
            or drop it here.
          </p>
        )}
        <div className="messages">
          {/* Always in the page, so that screen readers notice what appears in it. */}
          <div className="notes" role="status" aria-atomic="false">
            {source && !reading && <p className="unseen">{source.name} is ready.</p>}
            {source?.map.peak === 0 && !reading && (
              <p className="message">This file is silent, so there is nothing to draw.</p>
            )}
            {reading && (
              <div className="message">
                <p>
                  {reading.progress > 0 ? 'Measuring' : 'Reading'} {shorten(reading.name, 40)}
                </p>
                <span
                  className="progress"
                  role="progressbar"
                  aria-label="Measuring"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  {...(reading.progress > 0
                    ? { 'aria-valuenow': Math.round(reading.progress * 100) }
                    : {})}
                >
                  <span style={{ transform: `scaleX(${Math.max(0.04, reading.progress)})` }} />
                </span>
                {source && (
                  <Button
                    label="Cancel"
                    onClick={() => {
                      cancel();
                      // The button is about to go, and the keyboard needs somewhere to be.
                      opener.current?.focus();
                    }}
                  />
                )}
              </div>
            )}
            {notice && !reading && <p className="message">{notice}</p>}
          </div>
          {broken && (
            <p className="message message-alert" role="alert">
              The fonts did not load, so nothing can be drawn. Check the connection and reload.
            </p>
          )}
          {failed && (
            <p className="message message-alert" role="alert">
              {drawing?.broken
                ? 'The drawing code did not load. Check the connection and reload.'
                : 'These settings could not be drawn. Undo the last change, or start over.'}
            </p>
          )}
          {activity.state === 'failed' && (
            <div className="message message-alert" role="alert">
              <p>
                <strong>{shorten(activity.name, 40)}</strong> {activity.message}
              </p>
              <Button label="Choose another file" onClick={() => picker.current?.click()} />
              <Button
                bare
                label="Dismiss"
                icon={<XIcon size={16} />}
                onClick={() => {
                  dismiss();
                  opener.current?.focus();
                }}
              />
            </div>
          )}
        </div>
      </main>

      <Inspector
        settings={settings}
        seconds={seconds}
        type={type}
        holds={holds}
        onHolds={setHolds}
        onChange={change}
        library={compact ? library : null}
      />

      {source ? (
        <Transport
          source={source}
          range={settings.range}
          player={player}
          follow={follow}
          canFollow={!calm}
          onFollow={setFollow}
          onRange={(range) => change({ range }, 'range')}
        />
      ) : (
        <div className="transport" />
      )}

      {over && (
        <div className="drop">
          <p>Drop the sound to draw it</p>
        </div>
      )}
    </div>
  );
}
