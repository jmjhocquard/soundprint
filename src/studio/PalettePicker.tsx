import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useId, useRef, useState } from 'react';
import { NAMED_PALETTES, PALETTE_GROUPS } from '../doc/palettes.ts';
import type { Palette } from '../doc/types.ts';
import { fromPicture, fromSound, readPaletteFile, writePalettes } from '../editor/palettes.ts';
import { Button, Choice, useHint } from './controls.tsx';
import { download } from './download.ts';
import { Item } from './MenuItem.tsx';
import { PopupTop } from './PopupTop.tsx';
import { PictureError, readPicture } from './pictures.ts';
import type { Sound } from './session.ts';
import { atChosen, useInPlace } from './useBeside.ts';
import { MOST_SAVED, usePalettes } from './usePalettes.ts';

const keyOf = ({ paper, inks }: Omit<Palette, 'id'>) => [paper, ...inks].join(' ').toLowerCase();

/** A palette as it is: its paper, with the inks printed on it. */
export function Swatches({ paper, inks }: Omit<Palette, 'id'>) {
  return (
    <span className="swatches" style={{ background: paper }}>
      {inks.map((ink, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: an ink is its place in the palette
        <span key={i} style={{ background: ink }} />
      ))}
    </span>
  );
}

interface PalettePickerProps {
  palette: Palette;
  /** The sound of the sheet, if it is there. */
  sound: Sound | null;
  /** `held` says that more of the same is coming, as with the arrow keys. */
  onChange(palette: Palette, held: boolean): void;
}

/** Said where the browser has no room or is told to keep nothing. */
const PASSING = 'This browser will forget it when the page closes. Save it as a file.';

/** The colours of the whole sheet: ready-made, saved, or found in a picture or a sound. */
export function PalettePicker({ palette, sound, onChange }: PalettePickerProps) {
  const id = useId();
  const hint = `${NAMED_PALETTES.length} palettes, and those you save. Everything in a palette colour changes with it.`;
  const about = useHint(hint);
  const { compact, place } = useInPlace(94);
  const popup = useRef<HTMLDivElement>(null);
  const { saved, save, forget } = usePalettes();
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const scheme = useRef(0);
  const picture = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const now = keyOf(palette);
  const named = [...saved, ...NAMED_PALETTES].find((one) => keyOf(one) === now);
  const kept = saved.some((one) => keyOf(one) === now);

  const fail = (why: string) => {
    setSaid('');
    setProblem(why);
  };
  const take = (next: Omit<Palette, 'id'>, words: string) => {
    setProblem('');
    setSaid(words);
    onChange({ id: 'custom', ...next }, false);
  };
  const look = async (chosen: File) => {
    try {
      const found = fromPicture(await readPicture(chosen));
      if (found) take(found, `Colours taken from ${chosen.name}.`);
      else fail('Nothing can be seen in that picture.');
    } catch (error) {
      fail(error instanceof PictureError ? error.message : 'That picture could not be read.');
    }
  };
  const load = async (chosen: File) => {
    const bytes = await chosen.arrayBuffer().catch(() => new ArrayBuffer(0));
    const read = readPaletteFile(bytes, chosen.name.replace(/\.[^.]+$/, ''));
    const [first] = read;
    if (!first) return fail(`There are no colours in ${chosen.name}.`);
    const { left, lasting } = save(read);
    const added = read.length - left;
    const words = `${added === 1 ? 'One palette added.' : `${added} palettes added.`}${lasting ? '' : ` ${PASSING}`}`;
    take(
      first,
      left ? `${words} ${left} did not fit beside yours, which can be ${MOST_SAVED}.` : words,
    );
  };
  const groups = [
    ...(saved.length ? [{ name: 'Mine', says: 'Kept in this browser.', palettes: saved }] : []),
    ...PALETTE_GROUPS,
  ];

  return (
    <div className="pick" data-hint={hint}>
      <span id={id} className="pick-label">
        Palette
      </span>
      {about.note}
      <Popover.Root
        onOpenChange={() => {
          setProblem('');
          setSaid('');
        }}
      >
        <Popover.Trigger
          className="pick-field"
          aria-labelledby={`${id} ${id}-now`}
          aria-describedby={about.id}
        >
          <span id={`${id}-now`} className="palette-now">
            {named?.name ?? 'Own colours'}
          </span>
          <Swatches {...palette} />
          <span className="pick-icon">
            <CaretDownIcon size={12} />
          </span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner className="popup-positioner" {...place}>
            <Popover.Popup
              ref={popup}
              className="popup palette-popup"
              data-in-place={compact || undefined}
              initialFocus={atChosen(popup)}
            >
              <PopupTop title="Palettes" back={compact}>
                <Menu.Root>
                  <Menu.Trigger className="button button-bare" aria-label="Save and open palettes">
                    <DotsThreeIcon size={20} />
                  </Menu.Trigger>
                  <Menu.Portal>
                    <Menu.Positioner className="popup-positioner" sideOffset={4} align="end">
                      <Menu.Popup className="popup menu">
                        <Item
                          name="Keep these colours"
                          disabled={kept || named !== undefined}
                          onClick={() => {
                            const names = new Set(saved.map(({ name }) => name));
                            let count = 1;
                            while (names.has(`My palette ${count}`)) count++;
                            const own = { ...palette, id: 'custom', name: `My palette ${count}` };
                            const { left, lasting } = save([own]);
                            if (left) {
                              fail(`${MOST_SAVED} palettes are kept already. Remove one first.`);
                            } else {
                              setProblem('');
                              setSaid(
                                `Kept as My palette ${count}.${lasting ? '' : ` ${PASSING}`}`,
                              );
                            }
                          }}
                        />
                        <Menu.Separator className="menu-separator" />
                        <Item name="Open a palette file" onClick={() => file.current?.click()} />
                        <Item
                          name={
                            saved.length ? 'Save mine as a file' : 'Save these colours as a file'
                          }
                          onClick={() => {
                            const name = named?.name ?? 'Own colours';
                            const own = { ...palette, id: 'custom', name };
                            download(
                              new Blob([writePalettes(saved.length ? saved : [own])], {
                                type: 'application/json',
                              }),
                              'palettes.json',
                            );
                          }}
                        />
                      </Menu.Popup>
                    </Menu.Positioner>
                  </Menu.Portal>
                </Menu.Root>
              </PopupTop>
              <div className="palette-from">
                <Button
                  label="From the sound"
                  hint="One way to read the strongest note and the tone. Sound has no colours of its own. Press again for another."
                  disabled={!sound}
                  onClick={() =>
                    sound && take(fromSound(sound.map, scheme.current++), 'Press again for others.')
                  }
                />
                <Button
                  label="From a picture"
                  hint="Finds the colours a picture is made of. The picture is only looked at, not kept."
                  onClick={() => picture.current?.click()}
                />
                <input
                  ref={picture}
                  type="file"
                  hidden
                  accept="image/*"
                  aria-label="Picture for a palette"
                  onChange={({ target }) => {
                    const [chosen] = target.files ?? [];
                    if (chosen) look(chosen);
                    target.value = '';
                  }}
                />
                <input
                  ref={file}
                  type="file"
                  hidden
                  accept=".json,.ase,.gpl,.css,.txt,application/json,text/*"
                  aria-label="Palette file"
                  onChange={({ target }) => {
                    const [chosen] = target.files ?? [];
                    if (chosen) load(chosen);
                    target.value = '';
                  }}
                />
              </div>
              {problem && (
                <p className="caution" role="alert">
                  {problem}
                </p>
              )}
              <p className="palette-said" role="status">
                {said}
              </p>
              <div className="palette-groups">
                {groups.map(({ name, says, palettes }) => (
                  <section key={name} className="palette-group">
                    <h3>{name}</h3>
                    <p className="quiet">{says}</p>
                    <Choice<string>
                      label={name}
                      className="palette-list"
                      value={palettes.some((one) => keyOf(one) === now) ? now : ''}
                      options={palettes.map((one) => ({
                        id: keyOf(one),
                        name: one.name,
                        face: (
                          <>
                            <Swatches {...one} />
                            <span className="palette-name">{one.name}</span>
                          </>
                        ),
                      }))}
                      onChange={(key) => {
                        const one = palettes.find((other) => keyOf(other) === key);
                        if (one) onChange(one, true);
                      }}
                    />
                    {name === 'Mine' && kept && (
                      <Button
                        className="hold"
                        label={`Remove ${named?.name ?? 'this palette'}`}
                        icon={<XIcon size={13} />}
                        onClick={() => forget({ ...palette, name: '' })}
                      />
                    )}
                  </section>
                ))}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
