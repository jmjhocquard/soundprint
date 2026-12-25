import { Dialog } from '@base-ui/react/dialog';
import { Menu } from '@base-ui/react/menu';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isLocal } from '../fonts/local.ts';
import {
  BIN_DAYS,
  type Head,
  type KeptFont,
  type Store,
  type StoreTrouble,
} from '../storage/store.ts';
import { Ask } from './Ask.tsx';
import { Button } from './controls.tsx';
import { download } from './download.ts';
import { NameField } from './fields.tsx';
import { DOC_ENDING, TooLargeError } from './files.ts';
import type { Keeper } from './keeper.ts';
import { slugOf } from './messages.ts';
import type { Session } from './session.ts';

/** Why the open document is not kept, for a person to read. */
export const TROUBLES: Readonly<Record<StoreTrouble, string>> = {
  conflict: 'Another window has changed this document.',
  full: 'This browser has no room left. Delete documents that you no longer need, or save this one as a file.',
  large:
    'It holds more than 8 million characters, which is more than can be opened again. Take out some of its largest drawn paths or longest texts.',
  newer:
    'A newer Soundprint has been opened in this browser. Save this document as a file, then reload the page.',
  unavailable: 'This browser keeps nothing for this page. Save your document as a file.',
};

interface DocumentsProps {
  session: Session;
  keeper: Keeper;
  open: boolean;
  onOpen(open: boolean): void;
  /** Opens a kept document in the place of this one. */
  onPick(id: string): void;
  onNew(): void;
  onFile(): void;
  /** Gives the open document another name. */
  onRename(name: string): void;
  /** The open document was put in the bin. */
  onGone(): void;
}

/** All documents that this browser keeps. */
export function Documents({ open, onOpen, ...rest }: DocumentsProps) {
  const close = useRef<HTMLButtonElement>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="shade" />
        <Dialog.Popup className="browser documents" initialFocus={close}>
          <Shelf {...rest} close={close} onClose={() => onOpen(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type ShelfProps = Omit<DocumentsProps, 'open' | 'onOpen'> & {
  close: React.RefObject<HTMLButtonElement | null>;
  onClose(): void;
};

interface Question {
  title: string;
  text: string;
  yes: string;
  work(): Promise<unknown>;
}

interface Kept {
  heads: readonly Head[];
  fonts: readonly KeptFont[];
  used: number | null;
  /** Whether the browser may clear it when the disk is full. Null when it does not say. */
  safe: boolean | null;
}

async function look(store: Store): Promise<Kept> {
  const [heads, fonts, room, safe] = await Promise.all([
    store.heads(),
    store.fonts(),
    navigator.storage?.estimate?.().catch(() => null),
    navigator.storage?.persisted?.().catch(() => null),
  ]);
  return { heads, fonts, used: room?.usage ?? null, safe: safe ?? null };
}

function Shelf(props: ShelfProps) {
  const { session, keeper, close, onClose, onPick, onNew, onFile, onRename, onGone } = props;
  const { store } = keeper;
  const [kept, setKept] = useState<Kept | null>(null);
  const [trouble, setTrouble] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  /** Something that cannot be undone, until it has been answered. */
  const [asked, setAsked] = useState<Question | null>(null);

  const refresh = useCallback(async () => {
    if (!store) return;
    try {
      setKept(await look(store));
    } catch {
      setTrouble('The documents could not be read. Reload the page to try again.');
    }
  }, [store]);
  useEffect(() => {
    // What is open is written first, so that the list is right.
    keeper
      .flush()
      .then(() => keeper.portray())
      .then(refresh);
  }, [keeper, refresh]);

  const run = async (work: () => Promise<unknown>) => {
    setTrouble('');
    try {
      await work();
    } catch (error) {
      if (error instanceof TooLargeError) return setTrouble(error.message);
      setTrouble('That could not be done. Reload the page and try again.');
    }
    await refresh();
  };
  const rename = (head: Head, name: string) => {
    setRenaming(null);
    const next = name.trim().slice(0, 200);
    if (!next || next === head.name) return;
    run(async () => {
      if (head.id !== keeper.id) return store?.rename(head.id, next);
      onRename(next);
      return keeper.flush();
    });
  };
  const saveFile = (head: Head) =>
    run(async () => {
      const file = await keeper.fileOf(head.id);
      if (!file) throw new Error('It is gone.');
      download(file, `${slugOf(head.name) || 'soundprint'}${DOC_ENDING}`);
    });

  const here = kept?.heads.filter(({ binned }) => !binned) ?? [];
  const binned = kept?.heads.filter(({ binned }) => binned) ?? [];
  const { keeping } = keeper;
  const failed = keeping.state === 'failed' ? TROUBLES[keeping.why] : '';
  return (
    <>
      <div className="browser-top">
        <Dialog.Title className="browser-title">Documents</Dialog.Title>
        <p className="browser-count" role="status">
          {kept && (here.length === 1 ? '1 document' : `${here.length} documents`)}
        </p>
        <Button label="New document" onClick={onNew} />
        <Button label="Open a file" onClick={onFile} />
        <Button ref={close} bare label="Close" icon={<XIcon size={18} />} onClick={onClose} />
      </div>
      <div className="browser-main documents-main">
        {(trouble || failed) && (
          <p className="documents-trouble" role="alert">
            {trouble || failed}
          </p>
        )}
        {kept && here.length === 0 && (
          <p className="documents-none">
            Nothing is kept yet. A document is kept in this browser as soon as you change something
            on it.
          </p>
        )}
        <ul className="documents-list" aria-label="Documents">
          {here.map((head) => (
            <Card
              key={head.id}
              head={head}
              open={head.id === keeper.id}
              renaming={renaming === head.id}
              onPick={() => (head.id === keeper.id ? onClose() : onPick(head.id))}
              onRename={(name) => rename(head, name)}
            >
              <Item name="Rename" onClick={() => setRenaming(head.id)} />
              <Item name="Duplicate" onClick={() => run(async () => store?.copy(head.id))} />
              <Item name="Save as a file" onClick={() => saveFile(head)} />
              <Menu.Separator className="menu-separator" />
              <Item
                name="Delete"
                onClick={() =>
                  run(async () => {
                    await store?.bin(head.id, true);
                    if (head.id === keeper.id) onGone();
                  })
                }
              />
            </Card>
          ))}
        </ul>
        {binned.length > 0 && (
          <section className="documents-bin" aria-labelledby="documents-bin">
            <div className="documents-line">
              <h3 id="documents-bin">Deleted</h3>
              <p>They are removed for good after {BIN_DAYS} days.</p>
              <Button
                label="Remove all now"
                onClick={() =>
                  setAsked({
                    title:
                      binned.length === 1
                        ? 'Remove one document for good?'
                        : `Remove ${binned.length} documents for good?`,
                    text: 'Nothing can bring back what is removed here.',
                    yes: 'Remove for good',
                    work: async () => store?.remove(binned.map(({ id }) => id)),
                  })
                }
              />
            </div>
            <ul>
              {binned.map(({ id, name, bytes }) => (
                <li key={id} className="documents-row">
                  <span>{name}</span>
                  <span>{sizeOf(bytes)}</span>
                  <Button label="Put back" onClick={() => run(async () => store?.bin(id, false))} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {kept && kept.fonts.length > 0 && (
          <section className="documents-bin" aria-labelledby="documents-fonts">
            <div className="documents-line">
              <h3 id="documents-fonts">Your own fonts</h3>
              <p>Every document in this browser can use them.</p>
            </div>
            <ul>
              {kept.fonts.map(({ key, name, bytes }) => (
                <li key={key} className="documents-row">
                  <span>{name}</span>
                  <span>{sizeOf(bytes.byteLength)}</span>
                  <Button
                    label="Remove"
                    onClick={() =>
                      setAsked({
                        title: `Remove ${name}?`,
                        text: 'Documents that use this font will lack it from the next visit on, until you add its file again.',
                        yes: 'Remove the font',
                        work: async () => store?.removeFont(key),
                      })
                    }
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <Ask
        open={asked !== null}
        title={asked?.title ?? ''}
        onStay={() => setAsked(null)}
        ways={
          <>
            <Button
              solid
              label={asked?.yes ?? ''}
              onClick={() => {
                setAsked(null);
                if (asked) run(asked.work);
              }}
            />
            <Button label="Keep" onClick={() => setAsked(null)} />
          </>
        }
      >
        {asked?.text}
      </Ask>
      <footer className="documents-foot">
        <p>
          Documents stay in this browser, on this computer
          {kept?.used ? `, and take ${sizeOf(kept.used)}` : ''}. Clearing its site data removes
          them. {usesOwnFont(session) && 'Fonts of your own are not part of a saved file.'}
        </p>
        {kept?.safe === false && here.length > 0 && (
          <Button
            label="Protect them"
            hint="Asks the browser not to clear them by itself when the disk is full."
            onClick={() =>
              run(async () => {
                if (await navigator.storage.persist()) return;
                setTrouble(
                  'The browser did not agree. It may once this page has been used more often. Save what matters as a file.',
                );
              })
            }
          />
        )}
      </footer>
    </>
  );
}

const usesOwnFont = ({ editor }: Session): boolean =>
  [...editor.shown.objects.values()].some(
    (object) => object.kind === 'text' && isLocal(object.style.font),
  );

const Item = ({ name, onClick }: { name: string; onClick(): void }) => (
  <Menu.Item className="menu-item menu-item-plain" onClick={onClick}>
    {name}
  </Menu.Item>
);

interface CardProps {
  head: Head;
  open: boolean;
  renaming: boolean;
  onPick(): void;
  onRename(name: string): void;
  /** What its menu offers. */
  children: React.ReactNode;
}

function Card({ head, open, renaming, onPick, onRename, children }: CardProps) {
  const { name, changed, bytes, look: picture } = head;
  const url = useUrl(picture);
  return (
    <li className="document" data-open={open || undefined}>
      <button type="button" className="document-pick" aria-label={`Open ${name}`} onClick={onPick}>
        <span className="document-frame">{url && <img src={url} alt="" />}</span>
      </button>
      {renaming ? (
        <NameField label="Name of the document" value={name} onDone={onRename} />
      ) : (
        <span className="document-name" title={name}>
          {name}
        </span>
      )}
      <span className="document-says">
        {open ? 'Open now' : whenOf(changed)} · {sizeOf(bytes)}
      </span>
      <Menu.Root>
        <Menu.Trigger className="button button-bare document-more" aria-label={`More for ${name}`}>
          <DotsThreeIcon size={20} weight="bold" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="popup-positioner" sideOffset={4} align="end">
            <Menu.Popup className="popup menu menu-narrow">{children}</Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </li>
  );
}

/** An address for bytes in memory, as long as the picture is shown. */
function useUrl(file: Head['look']): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setUrl(null);
    const next = URL.createObjectURL(new Blob([file.bytes], { type: file.type }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

export const sizeOf = (bytes: number): string =>
  bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;

const STEPS = [
  [60, 'second'],
  [60, 'minute'],
  [24, 'hour'],
  [7, 'day'],
] as const;

/** "5 minutes ago", and the date for anything older than a week. */
export function whenOf(time: number, now = Date.now()): string {
  let ago = Math.max(0, (now - time) / 1000);
  if (ago < 60) return 'Just now';
  for (const [size, unit] of STEPS) {
    if (ago < size) {
      const count = Math.floor(ago);
      return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
    }
    ago /= size;
  }
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(time);
}
