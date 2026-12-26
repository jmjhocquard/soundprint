import { Combobox } from '@base-ui/react/combobox';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { useId, useMemo, useState } from 'react';
import { ALL_FAMILIES, type FamilyId } from '../art/families.ts';
import type { ArtObject, Doc } from '../doc/types.ts';
import { setFamily } from '../editor/artwork.ts';
import { useHint } from './controls.tsx';
import { SheetSample } from './SheetSample.tsx';
import type { Session } from './session.ts';
import { useBeside } from './useBeside.ts';

export interface FormChoice {
  /** Family and form, such as `strata/moments`. */
  id: string;
  family: FamilyId;
  form: string;
  name: string;
  familyName: string;
  hint: string;
  words: string;
}

export const FORMS: readonly FormChoice[] = ALL_FAMILIES.flatMap((family) =>
  family.forms.map((form) => ({
    id: `${family.id}/${form.id}`,
    family: family.id as FamilyId,
    ...{ form: form.id, name: form.name, familyName: family.name, hint: form.hint },
    words: `${family.name} ${form.name} ${form.hint} ${family.hint}`.toLowerCase(),
  })),
);

/**
 * Drawings with every word typed somewhere in their names or in what is said
 * about them. Those that are called so come first.
 */
export function formsFor(query: string): readonly FormChoice[] {
  const typed = query.toLowerCase().split(/\s+/).filter(Boolean);
  const called = ({ familyName, name }: FormChoice) => {
    const names = `${familyName} ${name}`.toLowerCase().split(' ');
    return typed.every((word) => names.some((part) => part.startsWith(word)));
  };
  const found = FORMS.filter(({ words }) => typed.every((word) => words.includes(word)));
  return [...found.filter(called), ...found.filter((choice) => !called(choice))];
}

/** As many as `desk.css` puts beside each other. */
const ACROSS = 4;
const SAMPLE = { width: 80, height: 100 };

/** A small sheet with nothing but the artwork on it, in the colours it has now. */
export function sampleOf(doc: Doc, like: ArtObject, { family, form }: FormChoice): Doc {
  const { auto: _, offset: __, ...plain } = like;
  const { width, height } = SAMPLE;
  // Finer lines than this would vanish in so small a picture.
  const line = width / 420;
  const place = { x: width / 2, y: height / 2, width: width * 0.86, height: height * 0.86 };
  const object = setFamily(
    { ...plain, mappings: [], hidden: false, opacity: 1, blend: 'normal' },
    ...([family, form] as const),
  );
  return {
    ...doc,
    page: { ...doc.page, width, height, bleed: 0, margin: 0, safe: 0 },
    layout: null,
    objects: [
      {
        ...object,
        ...{ id: `sample ${family}/${form}`, line },
        place: { ...place, turn: 0, flipX: false, flipY: false },
      },
    ],
  };
}

interface FormPickerProps {
  session: Session;
  doc: Doc;
  /** The artwork as it is now, for its colours and its sound. */
  like: ArtObject;
  /** Null when the selected artworks differ. */
  value: FormChoice | null;
  /** What the field says instead of the whole name of the drawing. */
  says?: string | null;
  /** What this drawing shows of the sound. */
  about?: string | null;
  onChange(choice: FormChoice): void;
}

/** What an artwork draws, chosen from pictures of the present sound. */
export function FormPicker(props: FormPickerProps) {
  const { session, doc, like, value, says, onChange } = props;
  const id = useId();
  const ways = `${FORMS.length} ways to draw the sound, each shown with the sound of this sheet.`;
  const hint = props.about ? `${props.about} One of ${ways}` : ways;
  const about = useHint(hint);
  const beside = useBeside(94);
  const [query, setQuery] = useState('');
  const found = useMemo(() => formsFor(query), [query]);
  return (
    <div className="pick" data-hint={hint}>
      <span id={id} className="pick-label">
        Drawing
      </span>
      {about.note}
      <Combobox.Root<FormChoice>
        items={FORMS}
        value={value}
        onValueChange={(next) => next && onChange(next)}
        itemToStringLabel={({ familyName, name }) => `${familyName}, ${name}`}
        isItemEqualToValue={(a, b) => a.id === b.id}
        filteredItems={found}
        inputValue={query}
        onInputValueChange={setQuery}
        autoHighlight
        grid
      >
        <Combobox.Trigger
          className="pick-field"
          aria-labelledby={`${id} ${id}-value`}
          aria-describedby={about.id}
        >
          <span id={`${id}-value`}>
            {says ?? (value ? `${value.familyName}, ${value.name}` : 'Mixed')}
          </span>
          <span className="pick-icon">
            <CaretDownIcon size={12} />
          </span>
        </Combobox.Trigger>
        <Combobox.Portal>
          <Combobox.Positioner className="popup-positioner" {...beside}>
            <Combobox.Popup className="popup forms" aria-label="Drawings">
              <Combobox.Input
                className="fonts-search"
                aria-label="Search drawings"
                placeholder="Name or what it shows, such as circles"
                spellCheck={false}
              />
              <Combobox.Empty className="fonts-empty">
                No drawing fits this. Try a shape, such as “rings” or “lines”.
              </Combobox.Empty>
              <Combobox.List className="forms-list">
                <Rows {...{ session, doc, like }} />
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
    </div>
  );
}

type Shared = Pick<FormPickerProps, 'session' | 'doc' | 'like'>;

function Rows(shared: Shared) {
  const found = Combobox.useFilteredItems<FormChoice>();
  const rows = Array.from({ length: Math.ceil(found.length / ACROSS) }, (_, i) =>
    found.slice(i * ACROSS, (i + 1) * ACROSS),
  );
  return rows.map((row) => (
    <Combobox.Row key={row[0]?.id} className="forms-row">
      {row.map((choice) => (
        <Combobox.Item
          key={choice.id}
          value={choice}
          className="forms-item"
          aria-label={`${choice.familyName}, ${choice.name}. ${choice.hint}`}
          title={choice.hint}
        >
          <Sample {...shared} choice={choice} />
          <span className="forms-name">{choice.name}</span>
          <span className="forms-family">{choice.familyName}</span>
        </Combobox.Item>
      ))}
    </Combobox.Row>
  ));
}

function Sample({ session, doc, like, choice }: Shared & { choice: FormChoice }) {
  const sample = useMemo(() => sampleOf(doc, like, choice), [doc, like, choice]);
  return <SheetSample {...{ session }} doc={sample} className="forms-sample" />;
}
