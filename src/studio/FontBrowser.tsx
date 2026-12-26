import { Dialog } from '@base-ui/react/dialog';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CaretUpIcon } from '@phosphor-icons/react/dist/csr/CaretUp';
import { StarIcon } from '@phosphor-icons/react/dist/csr/Star';
import { UploadSimpleIcon } from '@phosphor-icons/react/dist/csr/UploadSimple';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import {
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { TextObject, TextStyle } from '../doc/types.ts';
import * as type from '../editor/type.ts';
import { wordsOf } from '../editor/words.ts';
import { type CatalogueFamily, specimenOf } from '../fonts/catalogue.ts';
import {
  COLLECTIONS,
  canWrite,
  choose,
  foundriesOf,
  NO_WISH,
  type Pairing,
  partnersOf,
  SCRIPT_NAMES,
  type Shelf,
  STYLES,
  scriptsOf,
  type Wish,
} from '../fonts/collections.ts';
import { isLocal } from '../fonts/local.ts';
import { FontError } from '../text/engine.ts';
import { Button, Fader } from './controls.tsx';
import { LISTED } from './FontPicker.tsx';
import { Pick } from './fields.tsx';
import { previewOf } from './previews.ts';
import type { Session } from './session.ts';
import { useMedia } from './useMedia.ts';
import { useSize } from './useSize.ts';
import { useTaste } from './useTaste.ts';

/** How a family is to be drawn: which of its cuts, and where on its axes. */
export type Cut = { [Part in 'italic' | 'axes']: TextStyle[Part] };

interface FontBrowserProps {
  session: Session;
  open: boolean;
  onOpen(open: boolean): void;
  /** The text that a font is chosen for. */
  like: TextObject;
  onUse(family: CatalogueFamily, cut: Cut): void;
  onPair(pairing: Pairing): void;
}

/** The whole library of fonts, to look through, compare and choose from. */
export function FontBrowser({ open, onOpen, ...rest }: FontBrowserProps) {
  const search = useRef<HTMLInputElement>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="shade" />
        <Dialog.Popup className="browser" initialFocus={search}>
          <Browser {...rest} search={search} onClose={() => onOpen(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const SHELVES: readonly { id: Shelf; name: string }[] = [
  { id: 'all', name: 'All fonts' },
  { id: 'liked', name: 'Favourites' },
  { id: 'recent', name: 'Used last' },
  { id: 'own', name: 'From my files' },
  { id: 'independent', name: 'Independent foundries' },
  { id: 'variable', name: 'Variable fonts' },
  { id: 'pairs', name: 'In a pairing' },
];
const EMPTY: Partial<Record<Shelf, string>> = {
  liked: 'Nothing here yet. The star beside a font keeps it here.',
  recent: 'Nothing here yet. Fonts you use turn up here.',
  own: 'Nothing here yet. Add a TTF, OTF, WOFF or WOFF2 file. It stays on this computer.',
};

type BrowserProps = Omit<FontBrowserProps, 'open' | 'onOpen'> & {
  search: RefObject<HTMLInputElement | null>;
  onClose(): void;
};

function Browser({ session, like, onUse, onPair, search, onClose }: BrowserProps) {
  const { taste, like: mark } = useTaste();
  const [wish, setWish] = useState<Wish>(NO_WISH);
  const [words, setWords] = useState('');
  const [size, setSize] = useState(36);
  const [id, setId] = useState(like.style.font);
  const [problem, setProblem] = useState('');
  /** On a phone the list needs the room, so the rest about a font waits until it is asked for. */
  const small = useMedia(PHONE);
  const [more, setMore] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const field = useId();
  /** What the text on the sheet says, on one line. */
  const [says] = useState(() =>
    (wordsOf(session.editor.doc, like.id)?.value ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
  );
  const { ownFonts } = session;
  const all = useMemo(() => [...ownFonts, ...LISTED], [ownFonts]);
  const found = useMemo(() => choose(all, wish, taste), [all, wish, taste]);
  const foundries = useMemo(() => foundriesOf(all), [all]);
  const languages = useMemo(() => scriptsOf(all), [all]);
  const chosen = session.family(id);
  const want = (part: Partial<Wish>) => setWish((now) => ({ ...now, ...part }));
  /** One place on the rail. Search, foundry and language stay as they are. */
  const go = (part: Partial<Wish>) => want({ shelf: 'all', tag: null, collection: null, ...part });
  const plainShelf = wish.tag === null && wish.collection === null;
  const show = (next: string) => {
    if (!found.some((family) => family.id === next)) setWish(NO_WISH);
    setId(next);
  };

  const add = async (files: readonly File[]) => {
    setProblem('');
    for (const one of files) {
      try {
        const family = await session.addFont(one);
        setWish({ ...NO_WISH, shelf: 'own' });
        setId(family.id);
      } catch (error) {
        const why = error instanceof FontError ? error.message : 'This file could not be read.';
        setProblem(`${one.name}: ${why}`);
      }
    }
  };

  return (
    <>
      <div className="browser-top">
        <Dialog.Title className="browser-title">Fonts</Dialog.Title>
        <input
          ref={search}
          type="search"
          className="browser-search"
          aria-label="Search fonts"
          placeholder="Name, maker or style"
          spellCheck={false}
          value={wish.query}
          onChange={({ target }) => want({ query: target.value })}
        />
        <label className="unseen" htmlFor={field}>
          Your own words
        </label>
        <div className="browser-words">
          <input
            id={field}
            type="text"
            placeholder="Your own words"
            maxLength={80}
            spellCheck={false}
            value={words}
            onChange={({ target }) => setWords(target.value)}
          />
          {says !== '' && words === '' && (
            <button type="button" className="text-button" onClick={() => setWords(says)}>
              Use those on the sheet
            </button>
          )}
        </div>
        <Fader
          label="Size"
          hint="How large the samples are."
          value={size}
          rest={36}
          {...{ min: 16, max: 120, step: 1 }}
          onChange={setSize}
        />
        <Button
          label="Add font files"
          icon={<UploadSimpleIcon size={16} />}
          onClick={() => file.current?.click()}
        />
        <input
          ref={file}
          type="file"
          hidden
          multiple
          accept=".ttf,.otf,.woff,.woff2,font/*"
          aria-label="Font files"
          onChange={({ target }) => {
            const files = [...(target.files ?? [])];
            target.value = '';
            add(files);
          }}
        />
        <Button bare label="Close" icon={<XIcon size={18} />} onClick={onClose} />
      </div>
      <nav className="browser-rail" aria-label="Collections">
        {SHELVES.map((shelf) => (
          <button
            key={shelf.id}
            type="button"
            className="browser-shelf"
            aria-pressed={wish.shelf === shelf.id && plainShelf}
            onClick={() => go({ shelf: shelf.id })}
          >
            {shelf.name}
          </button>
        ))}
        <h3>For a job</h3>
        {COLLECTIONS.map(({ id: own, name, says }) => (
          <button
            key={own}
            type="button"
            className="browser-shelf"
            title={says}
            aria-pressed={wish.collection === own}
            onClick={() => go({ collection: own })}
          >
            {name}
          </button>
        ))}
        <h3>Styles</h3>
        {STYLES.map(({ tag, says }) => (
          <button
            key={tag}
            type="button"
            className="browser-shelf"
            title={says}
            aria-pressed={wish.tag === tag}
            onClick={() => go({ tag })}
          >
            {tag}
          </button>
        ))}
      </nav>
      <div className="browser-main">
        <div className="browser-filters">
          <Pick<string>
            label="Foundry"
            value={wish.foundry ?? ''}
            groups={[
              { options: [{ id: '', name: 'Any' }] },
              { options: foundries.map(({ name, many }) => ({ id: name, name, note: `${many}` })) },
            ]}
            onChange={(next) => want({ foundry: next || null })}
          />
          <Pick<string>
            label="Language"
            value={wish.script ?? ''}
            groups={[{ options: [{ id: '', name: 'Any' }] }, { options: languages }]}
            onChange={(next) => want({ script: next || null })}
          />
          <p className="browser-count" role="status">
            {found.length === 1 ? '1 font' : `${found.length} fonts`}
          </p>
        </div>
        {problem && (
          <p className="caution" role="alert">
            {problem}
          </p>
        )}
        {found.length === 0 ? (
          <div className="browser-none">
            <p>
              {(wish.query === '' && plainShelf && EMPTY[wish.shelf]) ||
                'No font fits all of this.'}
            </p>
            <Button label="Show all fonts" onClick={() => setWish(NO_WISH)} />
          </div>
        ) : (
          <Rows {...{ session, found, words, size, id }} liked={taste.liked} onChoose={setId} />
        )}
      </div>
      {chosen && (
        <Details
          key={chosen.id}
          {...{ session, like }}
          words={words || says}
          family={chosen}
          liked={taste.liked.includes(chosen.id)}
          onLike={(on) => mark(chosen.id, on)}
          onShow={show}
          more={small ? more : null}
          onMore={setMore}
          onPair={(pairing) => {
            onPair(pairing);
            onClose();
          }}
          onUse={(cut) => {
            onUse(chosen, cut);
            onClose();
          }}
        />
      )}
    </>
  );
}

interface RowsProps {
  session: Session;
  found: readonly CatalogueFamily[];
  words: string;
  size: number;
  id: string;
  liked: readonly string[];
  onChoose(id: string): void;
}

/** Only the rows in sight are there, so that hundreds of fonts cost no more than ten. */
function Rows({ session, found, words, size, id, liked, onChoose }: RowsProps) {
  const box = useRef<HTMLDivElement>(null);
  const { height } = useSize(box);
  const [top, setTop] = useState(0);
  const list = useId();
  const tall = Math.round(size * 1.45) + 36;
  const at = found.findIndex((family) => family.id === id);

  const reveal = (index: number) => {
    const element = box.current;
    if (!element || index < 0) return;
    const [start, end] = [index * tall, (index + 1) * tall];
    if (start < element.scrollTop) element.scrollTop = start;
    else if (end > element.scrollTop + element.clientHeight) {
      // To a whole row, so that the one at the top is never cut through its name.
      element.scrollTop = Math.ceil((end - element.clientHeight) / tall) * tall;
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reveal` is made anew each time
  useLayoutEffect(() => reveal(at), [at]);
  /** Room under the last row, so that the end of the list lies on a whole row too. */
  const rest = found.length * tall > height && height > 0 ? height % tall : 0;
  // A wheel or a finger can leave a row cut through its name. Once it rests, it goes on to the next whole one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another list is another end
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let rested = element.scrollTop;
    const settle = () => {
      const [rows, was] = [element.scrollTop / tall, rested / tall];
      // Onwards, so that the smallest step moves the list. A pixel or so is no step.
      const near = Math.abs(rows - Math.round(rows)) * tall < 2;
      const whole = near ? Math.round(rows) : rows > was ? Math.ceil(rows) : Math.floor(rows);
      rested = whole * tall;
      if (Math.abs(rested - element.scrollTop) > 0.5) element.scrollTo({ top: rested });
    };
    const heeded = new AbortController();
    const options = { signal: heeded.signal, passive: true };
    // Safari says when a scroll ends only in its latest versions, and Firefox not after a wheel.
    // Then it has ended once nothing has moved for a while.
    const silent = !('onscrollend' in window);
    let byTime = silent;
    let held = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      clearTimeout(timer);
      byTime = silent;
      settle();
    };
    const wait = () => {
      clearTimeout(timer);
      if (byTime && !held) timer = setTimeout(end, 160);
    };
    const hold = (on: boolean) => () => {
      held = on;
      wait();
    };
    element.addEventListener('scrollend', end, options);
    element.addEventListener('scroll', wait, options);
    element.addEventListener('touchstart', hold(true), options);
    element.addEventListener('touchend', hold(false), options);
    element.addEventListener('touchcancel', hold(false), options);
    element.addEventListener(
      'wheel',
      () => {
        byTime = true;
        wait();
      },
      options,
    );
    heeded.signal.addEventListener('abort', () => clearTimeout(timer));
    return () => heeded.abort();
  }, [tall, found]);
  // Another list or another size begins with the chosen font in the middle.
  // biome-ignore lint/correctness/useExhaustiveDependencies: moving through the list is no reason
  useLayoutEffect(() => {
    const above = Math.floor((height / tall - 1) / 2);
    if (box.current) box.current.scrollTop = Math.max(0, at - Math.max(0, above)) * tall;
  }, [found, tall, height > 0]);

  const press = (event: KeyboardEvent) => {
    const page = Math.max(1, Math.floor(height / tall) - 1);
    const ways: Record<string, number> = {
      ...{ ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: found.length - 1 },
      ...{ PageDown: at + page, PageUp: at - page },
    };
    const next = ways[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onChoose((found[Math.max(0, Math.min(found.length - 1, next))] as CatalogueFamily).id);
  };

  const first = Math.max(0, Math.floor(top / tall) - 2);
  const last = Math.min(found.length, Math.ceil((top + height) / tall) + 2);
  // The chosen one is always there, because the keyboard is on it.
  const shown = Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i);
  if (at >= 0 && !shown.includes(at)) shown.push(at);
  return (
    <div
      ref={box}
      className="browser-list"
      role="listbox"
      aria-label="Fonts"
      tabIndex={0}
      aria-activedescendant={at < 0 ? undefined : `${list}-${at}`}
      onScroll={({ currentTarget }) => setTop(currentTarget.scrollTop)}
      onKeyDown={press}
    >
      <div style={{ height: found.length * tall + rest }} role="presentation">
        {shown.map((index) => {
          const family = found[index] as CatalogueFamily;
          const by = [...new Set([...family.designers, family.foundry])].filter(Boolean).join(', ');
          return (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the list has the keyboard
            // biome-ignore lint/a11y/useFocusableInteractive: the list points at the chosen one
            <div
              key={family.id}
              id={`${list}-${index}`}
              className="browser-row"
              role="option"
              aria-label={`${family.name}, by ${by}${liked.includes(family.id) ? ', favourite' : ''}`}
              aria-selected={index === at}
              aria-setsize={found.length}
              aria-posinset={index + 1}
              style={{ top: index * tall, height: tall }}
              onClick={() => onChoose(family.id)}
            >
              <p className="browser-says">
                <strong>{family.name}</strong>
                <span>
                  {words && canWrite(family, words) && isLarge(family)
                    ? 'Shown by its name here, because it is a large file'
                    : by}
                </span>
                {liked.includes(family.id) && <StarIcon size={13} weight="fill" />}
              </p>
              <Sample {...{ session, family, size }} text={words} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Larger files than this are not fetched only to look at a line of them. */
const LARGE = 1_500_000;
const isLarge = (family: CatalogueFamily) => (family.faces[0]?.bytes ?? 0) > LARGE;

interface SampleProps {
  session: Session;
  family: CatalogueFamily;
  size: number;
  /** Without words of its own, the name of the font is shown. */
  text: string;
  cut?: Cut;
}

/** Words in a font. The name comes from a small drawing, so looking through the list loads no fonts. */
function Sample({ session, family, size, text, cut }: SampleProps) {
  const wanted = cut ?? family.show;
  const style = { font: family.id, ...wanted } as TextStyle;
  const face = type.faceFor(family, style);
  const own = session.fontFile(face);
  const drawn = !cut && !isLocal(family.id) && (text === '' || face.bytes > LARGE);
  const [names, setNames] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  // The browser would take the letters from any font of the computer, and seem to have them.
  const lacks = text !== '' && !canWrite(family, text);
  const still = drawn || lacks;
  /** Another word is a reason to try again. */
  const again = failed ? text : '';
  useEffect(() => {
    if (!failed) return;
    const retry = () => setRound((now) => now + 1);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [failed]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` and `again` ask for another try
  useEffect(() => {
    if (still) return;
    let live = true;
    // Rows that only pass by while someone scrolls are not worth a download.
    const timer = setTimeout(
      () =>
        previewOf(family, face, own).then(
          (loaded) => {
            if (!live) return;
            setNames(loaded);
            setFailed(false);
          },
          () => live && setFailed(true),
        ),
      // Once it is there, moving an axis shows at once.
      names ? 0 : face.bytes > LARGE ? 500 : 140,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [still, family, face, own, names, round, again]);
  if (lacks) {
    return (
      <p className="browser-sample" data-state="failed">
        Lacks these letters. The sheet takes them from another font.
      </p>
    );
  }
  if (drawn) {
    return (
      <img
        className="browser-name"
        src={`${import.meta.env.BASE_URL}fonts/${specimenOf(family)}`}
        alt=""
        style={{ height: Math.round(size * 1.4) }}
        decoding="async"
      />
    );
  }
  const css: CSSProperties = {
    ...(!failed && { fontSize: size }),
    ...(names && { fontFamily: `${names}, sans-serif` }),
    fontVariationSettings:
      type
        .axesFor(family, style)
        .map((axis) => `"${axis.tag}" ${type.axisValue(style, axis)}`)
        .join(', ') || 'normal',
  };
  return (
    <p
      className="browser-sample"
      data-state={failed ? 'failed' : names ? 'ready' : 'loading'}
      style={css}
    >
      {failed
        ? own
          ? 'This browser cannot show this font in a list.'
          : 'This font could not be loaded.'
        : text || family.name}
    </p>
  );
}

interface DetailsProps {
  session: Session;
  family: CatalogueFamily;
  words: string;
  like: TextObject;
  liked: boolean;
  onLike(on: boolean): void;
  onShow(id: string): void;
  /** Whether all of it is shown. Null where there is always room for it. */
  more: boolean | null;
  onMore(on: boolean): void;
  onUse(cut: Cut): void;
  onPair(pairing: Pairing): void;
}

/** Upright and narrow. The same query is in `desk.css`. */
const PHONE = '(max-width: 599px) and (min-height: 500px)';
const LETTERS = 'ABCDEFGHIJKLM\nNOPQRSTUVWXYZ\nabcdefghijklm\nnopqrstuvwxyz\n0123456789 &?!';
const kilobytes = (bytes: number) =>
  bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;

/** One font: its cuts and axes, who made it, on what terms, and what goes with it. */
function Details(props: DetailsProps) {
  const { session, family, words, like, liked, onLike, onShow, more, onMore, onUse, onPair } =
    props;
  // What the sheet would show, so that nothing changes when it is used.
  const [cut, setCut] = useState<Cut>(() => {
    const { italic, axes } = type.setFont(like, family).style;
    return { italic, axes };
  });
  const style: TextStyle = { ...like.style, font: family.id, ...cut };
  const cuts = type.cutsOf(family);
  const named = type.cutOf(cuts, style);
  const { designers, foundry, licence, sourceUrl, scripts } = family;
  const partners = partnersOf(family.id);
  const face = type.faceFor(family, style);
  const local = isLocal(family.id);
  return (
    <aside
      className="browser-details"
      aria-label={`About ${family.name}`}
      data-folded={more === false || undefined}
    >
      <div className="browser-about">
        <h3 title={family.name}>{family.name}</h3>
        <Button
          bare
          label={liked ? 'Remove from favourites' : 'Add to favourites'}
          icon={<StarIcon size={18} weight={liked ? 'fill' : 'regular'} />}
          pressed={liked}
          onClick={() => onLike(!liked)}
        />
        {more !== null && (
          <button
            type="button"
            className="button button-bare"
            aria-label="More about this font"
            title="More about this font"
            aria-expanded={more}
            onClick={() => onMore(!more)}
          >
            {more ? <CaretDownIcon size={18} /> : <CaretUpIcon size={18} />}
          </button>
        )}
        <Button solid label="Use this font" onClick={() => onUse(cut)} />
      </div>
      <div className="browser-large">
        <Sample {...{ session, family, cut }} size={34} text={words || family.name} />
        {!family.symbols && <Sample {...{ session, family, cut }} size={15} text={LETTERS} />}
      </div>
      {cuts.length > 1 && (
        <Pick
          label="Style"
          value={named?.id ?? null}
          other="Own setting"
          groups={[{ options: cuts }]}
          onChange={(id) => {
            const next = cuts.find((item) => item.id === id);
            if (next) setCut({ italic: next.italic, axes: { ...cut.axes, ...next.axes } });
          }}
        />
      )}
      {type.axesFor(family, style).map((axis) => {
        const { tag, name, min, max } = axis;
        return (
          <Fader
            key={tag}
            label={name}
            hint={`This font can be drawn at every setting from ${min} to ${max}.`}
            value={type.axisValue(style, axis)}
            rest={axis.default}
            {...{ min, max, step: max - min > 20 ? 1 : max - min > 2 ? 0.1 : 0.01 }}
            onChange={(value) => setCut({ ...cut, axes: { ...cut.axes, [tag]: value } })}
          />
        );
      })}
      {partners.length > 0 && (
        <section className="browser-pairs">
          <h4>Goes well with</h4>
          {partners.map(({ id, why, pairing }) => {
            const other = session.family(id);
            return (
              other && (
                <div key={id}>
                  <button type="button" className="text-button" onClick={() => onShow(id)}>
                    {other.name}
                  </button>
                  <p className="quiet">{why}</p>
                  <Button
                    label="Set the sheet in both"
                    hint="The title in one, all other words in the other."
                    onClick={() => onPair(pairing)}
                  />
                </div>
              )
            );
          })}
        </section>
      )}
      <dl className="browser-facts">
        {designers.length > 0 && (
          <div>
            <dt>Design</dt>
            <dd>{designers.join(', ')}</dd>
          </div>
        )}
        {foundry && (
          <div>
            <dt>Foundry</dt>
            <dd>{foundry}</dd>
          </div>
        )}
        {scripts.length > 0 && (
          <div>
            <dt>Languages</dt>
            <dd>{scripts.map((script) => SCRIPT_NAMES[script] ?? script).join(', ')}</dd>
          </div>
        )}
        <div>
          <dt>Licence</dt>
          <dd>
            {local ? (
              licence || 'The file does not say. Check that you may use it.'
            ) : (
              <a
                href={`${import.meta.env.BASE_URL}fonts/${family.id}/LICENSE.txt`}
                target="_blank"
                rel="noreferrer"
              >
                {licence === 'OFL-1.1' ? 'SIL Open Font License 1.1' : licence}
              </a>
            )}
          </dd>
        </div>
        {/^https:/.test(sourceUrl) && (
          <div>
            <dt>Source</dt>
            <dd>
              <a href={sourceUrl} target="_blank" rel="noreferrer">
                {new URL(sourceUrl).hostname.replace(/^www\./, '')}
              </a>
            </dd>
          </div>
        )}
        <div>
          <dt>This cut</dt>
          <dd>{kilobytes(face.bytes)}</dd>
        </div>
      </dl>
    </aside>
  );
}
