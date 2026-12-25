import { Dialog } from '@base-ui/react/dialog';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { type KeyboardEvent, type RefObject, useMemo, useRef, useState } from 'react';
import { ALL_FAMILIES } from '../art/families.ts';
import { LAYOUT_GROUPS } from '../doc/layouts.ts';
import type { Doc } from '../doc/types.ts';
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
import { Button } from '../studio/controls.tsx';
import { Pick } from './fields.tsx';
import { SheetSample } from './SheetSample.tsx';
import type { Session } from './session.ts';

interface PresetBrowserProps {
  session: Session;
  open: boolean;
  onOpen(open: boolean): void;
  onUse(preset: Preset): void;
}

/** Every preset, each shown on the sheet that is open. */
export function PresetBrowser({ open, onOpen, ...rest }: PresetBrowserProps) {
  const search = useRef<HTMLInputElement>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="shade" />
        <Dialog.Popup className="browser preset-browser" initialFocus={search}>
          <Browser {...rest} search={search} onClose={() => onOpen(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type BrowserProps = Omit<PresetBrowserProps, 'open' | 'onOpen'> & {
  search: RefObject<HTMLInputElement | null>;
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

function Browser({ session, onUse, search, onClose }: BrowserProps) {
  const [doc] = useState<Doc>(() => session.editor.doc);
  const [wish, setWish] = useState<PresetWish>(NO_PRESET_WISH);
  const list = useRef<HTMLDivElement>(null);
  /** The one card that Tab stops at. */
  const [stop, setStop] = useState<string | null>(null);
  const groups = useMemo(() => presetsFor(wish), [wish]);
  const found = groups.flatMap(({ presets }) => presets);
  const tab = found.some(({ id }) => id === stop) ? stop : found[0]?.id;
  const want = (part: Partial<PresetWish>) => {
    setWish((now) => ({ ...now, ...part }));
    list.current?.scrollTo({ top: 0 });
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
        <p className="browser-count" role="status">
          {found.length === 1 ? '1 preset' : `${found.length} presets`}
        </p>
        <Button bare label="Close" icon={<XIcon size={18} />} onClick={onClose} />
      </div>
      <nav className="browser-rail" aria-label="Collections">
        {[{ id: null, name: 'All presets' }, ...PRESET_GROUPS].map(({ id, name }) => (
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
        <div className="browser-filters">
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
        {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between the buttons in it */}
        <div className="preset-list" ref={list} onKeyDown={press}>
          {groups.map(({ id, name, says, presets }) => (
            <section key={id} aria-labelledby={`presets-${id}`}>
              <h3 id={`presets-${id}`}>{name}</h3>
              <p className="quiet">{says}</p>
              <div className="preset-row">
                {presets.map((preset) => (
                  <Card
                    key={preset.id}
                    {...{ session, doc, preset }}
                    stop={preset.id === tab}
                    onReach={() => setStop(preset.id)}
                    onUse={() => {
                      onUse(preset);
                      onClose();
                    }}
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

interface CardProps {
  session: Session;
  doc: Doc;
  preset: Preset;
  /** Whether Tab stops here. */
  stop: boolean;
  onReach(): void;
  onUse(): void;
}

function Card({ session, doc, preset, stop, onReach, onUse }: CardProps) {
  const dressed = useMemo(() => preset.apply(doc), [preset, doc]);
  return (
    <button
      type="button"
      className="preset-card"
      data-preset={preset.id}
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
}
