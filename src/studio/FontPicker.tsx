import { Combobox } from '@base-ui/react/combobox';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { useId } from 'react';
import { CATALOGUE, type CatalogueFamily, specimenOf } from '../fonts/catalogue.ts';
import { matches } from '../fonts/collections.ts';
import { isLocal } from '../fonts/local.ts';
import { useHint } from './controls.tsx';
import { useBeside } from './useBeside.ts';

/** The ones that only stand in for missing letters are no choice for a design. */
export const LISTED = CATALOGUE.filter(({ tags }) => !tags.includes('Fallback')).sort((a, b) =>
  a.name.localeCompare(b.name, 'en'),
);

interface FontPickerProps {
  /** Null when the selected texts differ. */
  value: CatalogueFamily | null;
  /** Said when the family is not one of the library. */
  other: string;
  /** Fonts that a person brought along. They come first. */
  own: readonly CatalogueFamily[];
  onChange(family: CatalogueFamily): void;
}

/** The typeface of a text, from the library, each name drawn in its own letters. */
export function FontPicker({ value, other, own, onChange }: FontPickerProps) {
  const id = useId();
  const hint = 'Over 300 open typefaces. Search by name, designer, foundry or style.';
  const about = useHint(hint);
  const beside = useBeside(94);
  return (
    <div className="pick font-pick" data-hint={hint}>
      <span id={id} className="pick-label">
        Font
      </span>
      {about.note}
      <Combobox.Root<CatalogueFamily>
        items={own.length ? [...own, ...LISTED] : LISTED}
        value={value}
        onValueChange={(next) => next && onChange(next)}
        itemToStringLabel={({ name }) => name}
        isItemEqualToValue={(a, b) => a.id === b.id}
        filter={matches}
        autoHighlight
      >
        <Combobox.Trigger
          className="pick-field"
          aria-labelledby={`${id} ${id}-value`}
          aria-describedby={about.id}
        >
          <span id={`${id}-value`}>{value ? <Drawn family={value} /> : other}</span>
          <span className="pick-icon">
            <CaretDownIcon size={12} />
          </span>
        </Combobox.Trigger>
        <Combobox.Portal>
          <Combobox.Positioner className="popup-positioner" {...beside}>
            <Combobox.Popup className="popup fonts" aria-label="Fonts">
              <Combobox.Input
                className="fonts-search"
                aria-label="Search fonts"
                placeholder="Name, designer or style"
                spellCheck={false}
              />
              <Combobox.Empty className="fonts-empty">
                No font fits this. Try a style, such as “condensed” or “bitmap”.
              </Combobox.Empty>
              <Combobox.List className="fonts-list">
                {(family: CatalogueFamily) => (
                  <Combobox.Item key={family.id} value={family} className="fonts-item">
                    <Drawn {...{ family }} later />
                    <Combobox.ItemIndicator>
                      <CheckIcon size={14} />
                    </Combobox.ItemIndicator>
                    <span className="fonts-note">{family.tags[0] ?? 'Yours'}</span>
                  </Combobox.Item>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
    </div>
  );
}

/** The name of a font in its own letters, or in ours where it has none for that. */
const Drawn = ({ family, later }: { family: CatalogueFamily; later?: boolean }) =>
  family.symbols || isLocal(family.id) ? (
    <span>{family.name}</span>
  ) : (
    <img
      src={`${import.meta.env.BASE_URL}fonts/${specimenOf(family)}`}
      alt={family.name}
      loading={later ? 'lazy' : 'eager'}
      decoding="async"
    />
  );
