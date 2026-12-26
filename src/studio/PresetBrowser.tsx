import { Dialog } from '@base-ui/react/dialog';
import { Menu } from '@base-ui/react/menu';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { ALL_FAMILIES } from '../art/families.ts';
import { LAYOUT_GROUPS } from '../doc/layouts.ts';
import type { Doc } from '../doc/types.ts';
import { KEEP_NOTHING, type Keeping, keeping } from '../editor/keeping.ts';
import { hasNewer, type OwnPreset, writePresets } from '../editor/ownPresets.ts';
import { PRESET_GROUPS, type Preset } from '../editor/presets.ts';
import { USES, type Use } from '../presets/library.ts';
import {
  COLOURS,
  type ColourKind,
  factsOf,
  LETTERING,
  NO_PRESET_WISH,
  type PresetWish,
  presetsFor,
} from '../presets/shelf.ts';
import { nameOf } from '../storage/store.ts';
import { Button, Toggle } from './controls.tsx';
import { download } from './download.ts';
import { NameField, Pick } from './fields.tsx';
import { slugOf } from './messages.ts';
import { MINE, type PresetShelf } from './presetShelf.ts';
import { SheetSample, shapeOf } from './SheetSample.tsx';
import type { Session } from './session.ts';

interface PresetBrowserProps {
  session: Session;
  /** The presets that a person made. */
  shelf: PresetShelf;
  open: boolean;
  onOpen(open: boolean): void;
  /** The one that the sheet was made with last. */
  worn: string | null;
  onUse(preset: Preset): void;
}

/** Every preset, each shown on the sheet that is open. */
export function PresetBrowser({ open, onOpen, ...rest }: PresetBrowserProps) {
  const search = useRef<HTMLInputElement>(null);
  // Lasts while the page does, so that several presets can be tried in the same colours.
  const [keep, setKeep] = useState(KEEP_NOTHING);
  return (
    <Dialog.Root open={open} onOpenChange={onOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="shade" />
        <Dialog.Popup className="browser preset-browser" initialFocus={search}>
          <Browser {...rest} {...{ search, keep }} onKeep={setKeep} onClose={() => onOpen(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type BrowserProps = Omit<PresetBrowserProps, 'open' | 'onOpen'> & {
  search: RefObject<HTMLInputElement | null>;
  keep: Keeping;
  onKeep(keep: Keeping): void;
  onClose(): void;
};

const ANY = { options: [{ id: '', name: 'Any' }] };
const named = (names: readonly string[]) => ({
  options: names.map((name) => ({ id: name, name })),
});

/** The card that an arrow key leads to: the next one, or the nearest in the next row. */
function cardFrom(at: HTMLElement, cards: readonly HTMLElement[], key: string) {
  const index = cards.indexOf(at);
  if (key === 'ArrowRight') return cards[index + 1];
  if (key === 'ArrowLeft') return cards[index - 1];
  if (key === 'Home') return cards[0];
  if (key === 'End') return cards.at(-1);
  const down = key === 'ArrowDown';
  if (!down && key !== 'ArrowUp') return undefined;
  const { left, top } = at.getBoundingClientRect();
  const boxes = cards.map((card) => ({ card, box: card.getBoundingClientRect() }));
  const beyond = boxes.filter(({ box }) => (down ? box.top > top + 1 : box.top < top - 1));
  const tops = beyond.map(({ box }) => box.top);
  const row = down ? Math.min(...tops) : Math.max(...tops);
  const near = beyond.filter(({ box }) => Math.abs(box.top - row) < 1);
  near.sort((a, b) => Math.abs(a.box.left - left) - Math.abs(b.box.left - left));
  return near[0]?.card;
}

/** What is being typed for one of a person's own presets. */
type Naming = { id: string; what: 'name' | 'group' };

function Browser(props: BrowserProps) {
  const { session, shelf, worn, onUse, search, keep, onKeep, onClose } = props;
  const [doc] = useState<Doc>(() => session.editor.doc);
  const [sifting, setSifting] = useState(false);
  const filters = useId();
  const [wish, setWish] = useState<PresetWish>(NO_PRESET_WISH);
  const list = useRef<HTMLDivElement>(null);
  /** The one card that Tab stops at. */
  const [stop, setStop] = useState<string | null>(null);
  const mine = useSyncExternalStore(shelf.subscribe, shelf.groups);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [said, setSaid] = useState('');
  const [gone, setGone] = useState<OwnPreset | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const undo = useRef<HTMLButtonElement>(null);
  useEffect(() => void shelf.load(), [shelf]);
  // What had the focus went with the preset, and Tab would go on behind the window.
  useEffect(() => void (gone && undo.current?.focus()), [gone]);
  const groups = useMemo(() => presetsFor(wish, mine), [wish, mine]);
  const sifted = [wish.drawing, wish.layouts, wish.lettering, wish.colour, wish.use].filter(
    Boolean,
  );
  const found = groups.flatMap(({ presets }) => presets);
  const tab = found.some(({ id }) => id === stop) ? stop : found[0]?.id;
  const want = (part: Partial<PresetWish>) => {
    setWish((now) => ({ ...now, ...part }));
    list.current?.scrollTo({ top: 0 });
  };
  const say = (text: string, removed: OwnPreset | null = null) => {
    setSaid(text);
    setGone(removed);
  };
  /** Shows the group that something of one's own is in. */
  const showOwn = ({ group }: OwnPreset) => want({ ...NO_PRESET_WISH, collection: `own:${group}` });
  const save = async () => {
    const made = await shelf.make(doc, nameOf(doc));
    showOwn(made);
    say('');
    setNaming({ id: made.id, what: 'name' });
  };
  const bring = async (files: readonly File[]) => {
    let last: OwnPreset | undefined;
    let count = 0;
    let broken = 0;
    let newer = false;
    for (const one of files) {
      if (one.size > 100_000_000) continue;
      const text = await one.text();
      const { presets, partly } = await shelf.bring(text);
      newer ||= presets.length === 0 && hasNewer(text);
      count += presets.length;
      broken += partly;
      last = presets[0] ?? last;
    }
    if (last) showOwn(last);
    say(
      count === 0
        ? newer
          ? 'That file comes from a newer Soundprint. Reload the page to get it.'
          : 'There is no preset in that file.'
        : `${count === 1 ? 'One preset' : `${count} presets`} added.${broken ? ` ${count === 1 ? 'Parts of it' : `Parts of ${broken}`} could not be read and were left out.` : ''}`,
    );
  };
  const rename = async (own: OwnPreset, text: string) => {
    const what = naming?.what ?? 'name';
    setNaming(null);
    const next = text.trim().slice(0, 200);
    if (next === own[what] || (what === 'name' && !next)) return;
    const group = next === MINE ? '' : next;
    await shelf.change(own.id, what === 'name' ? { name: next } : { group });
    if (what === 'group' && wish.collection !== null) showOwn({ ...own, group });
  };
  const ownOf = ({ id }: Preset) => shelf.all.find((one) => one.id === id) ?? null;
  const act = async (own: OwnPreset, what: Deed) => {
    if (what === 'name' || what === 'group') return setNaming({ id: own.id, what });
    if (what === 'copy') {
      await shelf.add([{ ...own, name: `${own.name} copy` }]);
      return say(`${own.name} was duplicated.`);
    }
    if (what === 'file') {
      const blob = new Blob([writePresets([own])], { type: 'application/json' });
      return download(blob, `${slugOf(own.name) || 'preset'}.soundprint-preset.json`);
    }
    await shelf.remove(own.id);
    // The group may have gone with it.
    if (wish.collection && !shelf.groups().some(({ id }) => id === wish.collection)) {
      want({ collection: null });
    }
    say(`${own.name} was deleted.`, own);
  };
  const press = (event: KeyboardEvent<HTMLElement>) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>('.preset-card');
    if (!card || event.altKey || event.ctrlKey || event.metaKey) return;
    const cards = [...(list.current?.querySelectorAll<HTMLElement>('.preset-card') ?? [])];
    const next = cardFrom(card, cards, event.key);
    if (!next && !event.key.startsWith('Arrow')) return;
    event.preventDefault();
    next?.focus();
  };

  return (
    <>
      <div className="browser-top">
        <Dialog.Title className="browser-title">Presets</Dialog.Title>
        <input
          ref={search}
          type="search"
          className="browser-search"
          aria-label="Search presets"
          placeholder="Name, drawing, font or mood"
          spellCheck={false}
          value={wish.query}
          onChange={({ target }) => want({ query: target.value })}
        />
        <button
          type="button"
          className="button browser-sift"
          aria-expanded={sifting}
          aria-controls={filters}
          onClick={() => setSifting(!sifting)}
        >
          {sifted.length > 0 ? `Filters (${sifted.length})` : 'Filters'}
          <CaretDownIcon size={12} />
        </button>
        <Button
          label="Save this sheet"
          hint="Makes a preset of how the open sheet looks, without its words and pictures."
          onClick={save}
        />
        <Button label="Import" onClick={() => file.current?.click()} />
        <input
          ref={file}
          type="file"
          hidden
          multiple
          accept=".json,.soundprint,application/json"
          aria-label="Preset files"
          onChange={({ target }) => {
            const files = [...(target.files ?? [])];
            target.value = '';
            if (files.length > 0) bring(files);
          }}
        />
        <Button bare label="Close" icon={<XIcon size={18} />} onClick={onClose} />
      </div>
      <nav className="browser-rail" aria-label="Collections">
        {[{ id: null, name: 'All presets' }, ...mine, ...PRESET_GROUPS].map(({ id, name }) => (
          <button
            key={id}
            type="button"
            className="browser-shelf"
            aria-pressed={wish.collection === id}
            onClick={() => want({ collection: id })}
          >
            {name}
          </button>
        ))}
      </nav>
      <div className="browser-main">
        <div className="browser-filters" id={filters} hidden={!sifting}>
          <Pick<string>
            label="Drawing"
            value={wish.drawing ?? ''}
            groups={[ANY, { options: ALL_FAMILIES.map(({ id, name }) => ({ id, name })) }]}
            onChange={(next) => want({ drawing: next || null })}
          />
          <Pick<string>
            label="Layout"
            value={wish.layouts ?? ''}
            groups={[ANY, named(LAYOUT_GROUPS.map(({ name }) => name))]}
            onChange={(next) => want({ layouts: next || null })}
          />
          <Pick<string>
            label="Lettering"
            value={wish.lettering ?? ''}
            groups={[ANY, named(LETTERING)]}
            onChange={(next) => want({ lettering: next || null })}
          />
          <Pick<string>
            label="Colour"
            value={wish.colour ?? ''}
            groups={[ANY, { options: COLOURS }]}
            onChange={(next) => want({ colour: (next || null) as ColourKind | null })}
          />
          <Pick<string>
            label="Good for"
            value={wish.use ?? ''}
            groups={[ANY, named(USES)]}
            onChange={(next) => want({ use: (next || null) as Use | null })}
          />
        </div>
        <div className="preset-line">
          <p className="browser-count" role="status">
            {found.length === 1 ? '1 preset' : `${found.length} presets`}
          </p>
          <fieldset className="preset-keep" aria-label="Keep in every preset">
            <Toggle
              label="Keep my colours"
              hint="Shows every preset in the palette of the open sheet."
              checked={keep.colours}
              onChange={(colours) => onKeep({ ...keep, colours })}
            />
            <Toggle
              label="Keep my lettering"
              hint="Shows every preset in the fonts of the open sheet."
              checked={keep.type}
              onChange={(type) => onKeep({ ...keep, type })}
            />
          </fieldset>
        </div>
        <div className="preset-said" role="status">
          {said && (
            <>
              {said}
              {gone && (
                <Button
                  ref={undo}
                  label="Undo"
                  onClick={async () => {
                    await shelf.restore(gone);
                    say('');
                    requestAnimationFrame(() =>
                      list.current
                        ?.querySelector<HTMLElement>(`[data-preset="${CSS.escape(gone.id)}"]`)
                        ?.focus(),
                    );
                  }}
                />
              )}
            </>
          )}
        </div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between the buttons in it */}
        <div className="preset-list" ref={list} style={shapeOf(doc)} onKeyDown={press}>
          {groups.map(({ id, name, says, presets }) => (
            <section key={id} aria-labelledby={`presets-${id}`}>
              <h3 id={`presets-${id}`}>{name}</h3>
              <p className="quiet">{says}</p>
              <div className="preset-row">
                {presets.map((preset) => (
                  <Card
                    key={preset.id}
                    {...{ session, doc, preset, keep }}
                    own={ownOf(preset)}
                    worn={preset.id === worn}
                    stop={preset.id === tab}
                    onReach={() => setStop(preset.id)}
                    onUse={() => {
                      const { apply } = preset;
                      onUse({ ...preset, apply: (now) => keeping(now, apply(now), keep) });
                      onClose();
                    }}
                    naming={naming?.id === preset.id ? naming.what : null}
                    onName={rename}
                    onDo={act}
                  />
                ))}
              </div>
            </section>
          ))}
          {found.length === 0 && (
            <div className="browser-none">
              <p>No preset fits all of this.</p>
              <Button label="Show all presets" onClick={() => want(NO_PRESET_WISH)} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

type Deed = 'name' | 'group' | 'copy' | 'file' | 'remove';
const DEEDS: readonly (readonly [Deed, string])[] = [
  ['name', 'Rename'],
  ['group', 'Put in a group'],
  ['copy', 'Duplicate'],
  ['file', 'Save as a file'],
  ['remove', 'Delete'],
];

interface CardProps {
  session: Session;
  doc: Doc;
  preset: Preset;
  keep: Keeping;
  /** Set for one that the person made. */
  own: OwnPreset | null;
  naming: 'name' | 'group' | null;
  worn: boolean;
  /** Whether Tab stops here. */
  stop: boolean;
  onReach(): void;
  onUse(): void;
  onName(own: OwnPreset, text: string): void;
  onDo(own: OwnPreset, what: Deed): void;
}

function Card(props: CardProps) {
  const { session, doc, preset, keep, own, naming, worn, stop } = props;
  const { onReach, onUse, onName, onDo } = props;
  const dressed = useMemo(() => keeping(doc, preset.apply(doc), keep), [preset, doc, keep]);
  const card = (
    <button
      type="button"
      className="preset-card"
      data-preset={preset.id}
      aria-pressed={worn}
      tabIndex={stop ? 0 : -1}
      onFocus={onReach}
      onClick={onUse}
    >
      <span className="preset-frame">
        <SheetSample session={session} doc={dressed} className="preset-sample" />
        <span className="preset-failed">Cannot be shown now</span>
      </span>
      <span className="preset-card-name">{preset.name}</span>
      <span className="preset-says">{factsOf(preset).says}</span>
    </button>
  );
  if (!own) return card;
  return (
    <div className="preset-own">
      {card}
      {naming && (
        <NameField
          key={naming}
          label={naming === 'name' ? 'Name of the preset' : 'Name of its group'}
          value={own[naming]}
          onDone={(text) => onName(own, text)}
        />
      )}
      <Menu.Root>
        <Menu.Trigger
          className="button button-bare preset-more"
          aria-label={`More for ${own.name}`}
        >
          <DotsThreeIcon size={20} weight="bold" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="popup-positioner" sideOffset={4} align="end">
            <Menu.Popup className="popup menu menu-narrow">
              {DEEDS.map(([what, name]) => (
                <Menu.Item
                  key={what}
                  className="menu-item menu-item-plain"
                  onClick={() => onDo(own, what)}
                >
                  {name}
                </Menu.Item>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </div>
  );
}
