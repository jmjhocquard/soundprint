import { Collapsible } from '@base-ui/react/collapsible';
import { NumberField } from '@base-ui/react/number-field';
import { Select } from '@base-ui/react/select';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { UNITS } from '../doc/formats.ts';
import type { LengthUnit } from '../doc/types.ts';
import { NumberInput, useHint } from './controls.tsx';

interface NumProps {
  label: string;
  /** Null when the selected objects differ. */
  value: number | null;
  hint?: string;
  /** A sign or a few letters in front of the number, instead of the label above it. */
  sign?: ReactNode;
  /** With its label at the left, on the line of the other values. */
  across?: boolean;
  unit?: string;
  digits?: number;
  step?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  onCommit(value: number): void;
}

/** A number to type. It counts once it is finished, so half a number never moves anything. */
export function Num({
  label,
  value,
  hint,
  sign,
  across,
  unit,
  digits = 1,
  step = 1,
  min,
  max,
  disabled,
  onCommit,
}: NumProps) {
  const id = useId();
  const about = useHint(hint);
  const [draft, setDraft] = useState<number | null | undefined>(undefined);
  /** The press that is under way is what brought the focus here. */
  const fresh = useRef(false);
  const bounds = { ...(min !== undefined && { min }), ...(max !== undefined && { max }) };
  return (
    <div
      className="num"
      data-hint={hint}
      data-sign={sign !== undefined || undefined}
      data-across={across}
    >
      <label htmlFor={id}>
        {sign === undefined ? (
          label
        ) : (
          <>
            <span aria-hidden="true">{sign}</span>
            <span className="unseen">{label}</span>
          </>
        )}
      </label>
      {about.note}
      <NumberField.Root
        id={id}
        className="num-field"
        value={draft === undefined ? value : draft}
        {...bounds}
        step={step}
        locale="en"
        format={{ maximumFractionDigits: digits, useGrouping: false }}
        disabled={disabled ?? false}
        onValueChange={(next, { reason }) => {
          if (reason === 'input-change' || reason === 'input-clear' || reason === 'input-paste') {
            setDraft(next);
          } else if (reason !== 'input-blur') {
            setDraft(undefined);
            if (next !== null) onCommit(next);
          }
        }}
        onValueCommitted={(next, { reason }) => {
          setDraft(undefined);
          // A field that was only visited shows a rounded number, which is not a change.
          if (draft === undefined || reason !== 'input-blur' || next === null) return;
          if (value === null || next !== Number(value.toFixed(digits))) onCommit(next);
        }}
      >
        <NumberInput
          className="number"
          whole={digits === 0}
          aria-describedby={about.id}
          placeholder={value === null ? 'Mixed' : ''}
          onFocus={({ target }) => target.select()}
          onPointerDown={({ currentTarget }) => {
            fresh.current = document.activeElement !== currentTarget;
          }}
          onMouseUp={(event) => {
            const { selectionStart, selectionEnd, value: text } = event.currentTarget;
            // All of the number was selected. Safari would put a caret there where the press ends.
            const all = selectionStart === 0 && selectionEnd === text.length;
            if (fresh.current && all) event.preventDefault();
            fresh.current = false;
          }}
          onGiveUp={() => setDraft(undefined)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            // Leaving the field is what finishes a number.
            const field = event.currentTarget;
            field.blur();
            field.focus();
          }}
        />
      </NumberField.Root>
      {unit && (
        <span className="num-unit" aria-hidden="true">
          {unit}
        </span>
      )}
    </div>
  );
}

interface LengthProps extends Omit<NumProps, 'unit' | 'digits' | 'step'> {
  page: LengthUnit;
}

/** A length in the unit of the page. Everything outside it is in millimetres. */
export function Length({ page, value, min, max, onCommit, ...rest }: LengthProps) {
  const { size, digits } = UNITS[page];
  const shown = value === null ? null : Number((value / size).toFixed(digits + 1));
  return (
    <Num
      {...rest}
      value={shown}
      unit={page}
      digits={digits}
      step={page === 'in' ? 0.125 : page === 'cm' ? 0.1 : 1}
      {...(min !== undefined && { min: min / size })}
      {...(max !== undefined && { max: max / size })}
      onCommit={(next) => onCommit(next * size)}
    />
  );
}

export interface PickOption<T extends string> {
  id: T;
  name: string;
  /** Printed beside the name in the list. */
  note?: string | undefined;
}

interface PickProps<T extends string> {
  label: string;
  value: T | null;
  hint?: string;
  /** Said when the value is none of the options. */
  other?: string;
  groups: readonly { name?: string; options: readonly PickOption<T>[] }[];
  onChange(value: T): void;
}

/** One of many, in a list that opens. */
export function Pick<T extends string>({
  label,
  value,
  hint,
  other = 'Mixed',
  groups,
  onChange,
}: PickProps<T>) {
  const id = useId();
  const about = useHint(hint);
  const all = groups.flatMap(({ options }) => options);
  const chosen = all.find((option) => option.id === value);
  return (
    <div className="pick" data-hint={hint}>
      <span id={id} className="pick-label">
        {label}
      </span>
      {about.note}
      <Select.Root
        value={value}
        onValueChange={(next) => next !== null && onChange(next as T)}
        items={all.map((option) => ({ value: option.id, label: option.name }))}
        modal={false}
      >
        <Select.Trigger className="pick-field" aria-labelledby={id} aria-describedby={about.id}>
          <Select.Value>{() => chosen?.name ?? other}</Select.Value>
          <Select.Icon className="pick-icon">
            <CaretDownIcon size={12} />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner
            className="popup-positioner"
            sideOffset={4}
            align="end"
            alignItemWithTrigger={false}
          >
            <Select.Popup className="popup menu pick-list">
              {groups.map(({ name, options }) => (
                <Select.Group key={name ?? ''}>
                  {name && <Select.GroupLabel className="menu-label">{name}</Select.GroupLabel>}
                  {options.map((option) => (
                    <Select.Item
                      key={option.id}
                      value={option.id}
                      className="menu-item menu-item-plain"
                    >
                      <Select.ItemText render={<div />}>{option.name}</Select.ItemText>
                      <Select.ItemIndicator>
                        <CheckIcon size={14} />
                      </Select.ItemIndicator>
                      {option.note && <span className="pick-note">{option.note}</span>}
                    </Select.Item>
                  ))}
                </Select.Group>
              ))}
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}

/** The parts that the settings of anything are divided into. */
export type Part =
  | 'Sheet'
  | 'Words'
  | 'Drawing'
  | 'Sound'
  | 'Type'
  | 'Picture'
  | 'Texture'
  | 'Shape'
  | 'Colour'
  | 'Print'
  | 'Motion'
  | 'Place';

/** The one that is open. Null where all of them are shown. */
export const OpenPart = createContext<Part | null>(null);
/** Opens another part, where what belongs together lies in two of them. */
export const GoToPart = createContext<(part: Part) => void>(() => {});

interface SectionProps {
  title: string;
  part: Part;
  /** Nothing else is in its part, whose tab has said already what it is. */
  lone?: boolean;
  /** Closed ones hold what is seldom needed. */
  open?: boolean;
  /** Beside the title while it is open. */
  extra?: ReactNode;
  /** Beside the title, folded or not. */
  always?: ReactNode;
  /** What is in it, in a few words, while it is folded away. */
  summary?: string;
  /** What its fold is remembered by. The title, if nothing else. */
  id?: string;
  children: ReactNode;
}

const remembered = new Map<string, boolean>();

/** Settings that belong together. They can be folded away, and stay so for the next object too. */
export function Section({
  title,
  part,
  lone = false,
  open = true,
  extra,
  always,
  summary,
  id: key = title,
  children,
}: SectionProps) {
  const id = useId();
  const current = useContext(OpenPart);
  const [shown, setShown] = useState(remembered.get(key) ?? open);
  if (current !== null && current !== part) return null;
  if (lone && current !== null) {
    return (
      <section className="section section-lone" aria-labelledby={id}>
        <h2 id={id} className="unseen">
          {title}
        </h2>
        <div className="section-body">{children}</div>
      </section>
    );
  }
  return (
    <Collapsible.Root
      render={<section aria-labelledby={id} />}
      className="section"
      open={shown}
      onOpenChange={(next) => {
        remembered.set(key, next);
        setShown(next);
      }}
    >
      <div className="section-head">
        <h2 id={id}>
          <Collapsible.Trigger>
            {title}
            <CaretRightIcon size={10} weight="bold" />
          </Collapsible.Trigger>
        </h2>
        {!shown && summary && (
          <span className="section-summary" title={summary}>
            {summary}
          </span>
        )}
        {shown && extra}
        {always}
      </div>
      <Fold>{children}</Fold>
    </Collapsible.Root>
  );
}

/** What a heading folds away. It opens and closes at the pace of `--move`. */
const Fold = ({ children }: { children: ReactNode }) => (
  <Collapsible.Panel className="fold">
    <div className="section-body">{children}</div>
  </Collapsible.Panel>
);

interface MoreProps {
  title: string;
  children: ReactNode;
}

/** What few people need, folded away inside a group. */
export const More = ({ title, children }: MoreProps) => (
  <Collapsible.Root>
    <Collapsible.Trigger className="more">
      <CaretRightIcon size={11} weight="bold" />
      {title}
    </Collapsible.Trigger>
    <Collapsible.Panel className="fold">{children}</Collapsible.Panel>
  </Collapsible.Root>
);

interface NameFieldProps {
  label: string;
  value: string;
  /** With what was typed, or with the old value when it was given up. */
  onDone(text: string): void;
}

/** Takes the place of a name while it is changed. */
export function NameField({ label, value, onDone }: NameFieldProps) {
  const field = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const end = (text: string) => {
    // Going away takes the focus with it, which would end it once more.
    if (done.current) return;
    done.current = true;
    onDone(text);
  };
  useEffect(() => {
    // The menu it was called from gives the focus back when it closes, so this waits for that.
    const wait = setTimeout(() => field.current?.select(), 60);
    return () => clearTimeout(wait);
  }, []);
  return (
    <input
      ref={field}
      className="name-field"
      aria-label={label}
      defaultValue={value}
      maxLength={200}
      spellCheck={false}
      onBlur={({ target }) => end(target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          // Otherwise the dialog would close as well.
          event.preventDefault();
          end(value);
        }
        if (event.key === 'Enter') end(event.currentTarget.value);
      }}
    />
  );
}
