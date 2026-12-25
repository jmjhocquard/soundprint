import { Dialog } from '@base-ui/react/dialog';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useRef } from 'react';
import { version } from '../../package.json';
import { written } from './commands.ts';
import { Button, Toggle } from './controls.tsx';
import { SHORTCUTS } from './shortcuts.ts';

const SOURCE = 'https://github.com/jmjhocquard/soundprint';
const LINKS = [
  { name: 'Guide', href: `${SOURCE}/blob/main/docs/guide.md` },
  { name: 'Source code', href: SOURCE },
  { name: 'Report a problem', href: `${SOURCE}/issues` },
  { name: 'Licences of others', href: `${import.meta.env.BASE_URL}third-party-licenses.txt` },
] as const;

interface HelpProps {
  open: boolean;
  onOpen(open: boolean): void;
  /** Whether single letters are shortcuts. */
  singles: boolean;
  onSingles(on: boolean): void;
}

/** Every shortcut, and where to read more. */
export function Help({ open, onOpen, singles, onSingles }: HelpProps) {
  const close = useRef<HTMLButtonElement>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="shade" />
        <Dialog.Popup className="film help" initialFocus={close}>
          <div className="film-top">
            <Dialog.Title className="browser-title">Help and shortcuts</Dialog.Title>
            <Button
              ref={close}
              bare
              label="Close"
              icon={<XIcon size={16} />}
              onClick={() => onOpen(false)}
            />
          </div>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, and nothing in it takes the focus */}
          <section className="film-body help-body" aria-label="Shortcuts" tabIndex={0}>
            <p>
              Sounds, pictures and fonts stay on this computer. Nothing you make here is sent
              anywhere.
            </p>
            {SHORTCUTS.map(({ name, shortcuts }) => (
              <section key={name}>
                <h3>{name}</h3>
                <dl>
                  {shortcuts.map((one) => (
                    <div key={one.name}>
                      <dt>{one.name}</dt>
                      <dd>
                        {one.keys.map((keys) => (
                          <kbd key={keys}>{written(keys)}</kbd>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
            <p>
              Single keys work while the sheet or the list of layers has the focus. Click the sheet,
              or go there with Tab.
            </p>
            <Toggle
              label="Single-key shortcuts"
              hint="Turn them off if you speak to your computer, or press keys by accident. Those with Ctrl, Delete and the arrows stay."
              checked={singles}
              onChange={onSingles}
            />
          </section>
          <footer className="film-foot help-foot">
            <nav aria-label="More about Soundprint">
              {LINKS.map(({ name, href }) => (
                <a key={name} href={href} target="_blank" rel="noreferrer">
                  {name}
                </a>
              ))}
            </nav>
            <span>Version {version}</span>
          </footer>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
