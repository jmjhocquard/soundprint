import { NumberField } from '@base-ui/react/number-field';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Slider } from '@base-ui/react/slider';
import { Switch } from '@base-ui/react/switch';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import {
  createContext,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  useContext,
  useId,
  useRef,
} from 'react';

const Waiting = createContext(false);

/**
 * Choices that cannot be changed for now. A browser switches off the fields and
 * buttons in it, but keys, switches and bars are none of those, so they are told.
 */
export function Choices({ disabled, className, children }: ChoicesProps) {
  return (
    <Waiting value={disabled}>
      <fieldset {...{ disabled, className }}>{children}</fieldset>
    </Waiting>
  );
}
interface ChoicesProps {
  disabled: boolean;
  className?: string;
  children: ReactNode;
}

/** Says what a control does to screen readers as well. `InfoLine` shows the same words. */
export function useHint(hint: string | undefined) {
  const id = useId();
  return hint
    ? {
        id,
        note: (
          <span id={id} hidden>
            {hint}
          </span>
        ),
      }
    : { id: undefined, note: null };
}

/** A finger that rests this long is reading the hint, so lifting it changes nothing. */
export const HOLD_MS = 500;

/** How far a finger moves before it is clear whether it drags the bar or scrolls the panel. */
const SLOP = 8;

/**
 * A finger that lands on a bar may be about to scroll. The bar waits: a tap or
 * a sideways drag moves it. A scroll or a long hold leaves it alone.
 */
function useTouchGuard(value: number, onChange: (value: number) => void) {
  const press = useRef<{
    x: number;
    y: number;
    at: number;
    before: number;
    tapped: number | null;
    state: 'waiting' | 'dragging' | 'scrolling';
  } | null>(null);
  return {
    change(next: number, { reason, event, cancel }: Slider.Root.ChangeEventDetails) {
      const { current } = press;
      const byHand = reason === 'track-press' || reason === 'drag';
      if (!current || !byHand || current.state === 'dragging') return onChange(next);
      const point = 'touches' in event ? (event as TouchEvent).touches[0] : (event as MouseEvent);
      const across = Math.abs((point?.clientX ?? current.x) - current.x);
      const along = Math.abs((point?.clientY ?? current.y) - current.y);
      if (current.state === 'waiting' && across > SLOP && across > along) {
        current.state = 'dragging';
        return onChange(next);
      }
      if (reason === 'track-press') current.tapped = next;
      else if (Math.max(across, along) > SLOP) current.tapped = null;
      cancel();
    },
    handlers: {
      onPointerDownCapture({ pointerType, timeStamp: at, clientX: x, clientY: y }: PointerEvent) {
        press.current =
          pointerType === 'touch'
            ? { x, y, at, before: value, tapped: null, state: 'waiting' }
            : null;
      },
      onPointerUp({ timeStamp }: PointerEvent) {
        const { current } = press;
        press.current = null;
        if (current?.state !== 'waiting' || current.tapped === null) return;
        if (timeStamp - current.at < HOLD_MS) onChange(current.tapped);
      },
      onPointerCancel() {
        const { current } = press;
        if (!current) return;
        if (current.state === 'dragging') onChange(current.before);
        // The slider goes on following the finger after the browser has begun to scroll.
        current.state = 'scrolling';
      },
    },
  };
}

/**
 * For what is dragged, and has no click of its own. Chromium moves a touch to the nearest
 * thing that does, so without this a press on a bar lands on the button above it.
 */
export const pressable = { onClick() {} };

/**
 * In half the world a comma is what comes before the tenths. In a field of whole
 * numbers it can only stand between the thousands, and is left to it.
 */
const pointed = (text: string, whole: boolean) =>
  whole ? text : text.replace(/^([^.,]*),([^.,]*)$/, '$1.$2');

/** Puts a text in place of what is marked, as if it was typed. */
const type = (text: string) =>
  document.execCommand(text ? 'insertText' : 'delete', false, text || undefined);

/**
 * The input of a number field. A comma counts as a point, and Escape gives back
 * the number there was before one began to type.
 */
export function NumberInput({
  whole = false,
  onGiveUp,
  onKeyDown,
  onFocus,
  ...input
}: Omit<NumberField.Input.Props, 'onFocus' | 'onKeyDown'> & {
  whole?: boolean;
  onGiveUp?(): void;
  onFocus?(event: FocusEvent<HTMLInputElement>): void;
  onKeyDown?(event: KeyboardEvent<HTMLInputElement>): void;
}) {
  /** What was there when somebody began to type, or null while nobody does. */
  const before = useRef<string | null>(null);
  const seen = useRef('');
  return (
    <NumberField.Input
      {...input}
      onFocus={(event) => {
        before.current = null;
        seen.current = event.currentTarget.value;
        onFocus?.(event);
      }}
      onChange={({ currentTarget: field }) => {
        before.current ??= seen.current;
        const text = pointed(field.value, whole);
        if (text === field.value) return;
        const { selectionStart: at } = field;
        field.value = text;
        field.setSelectionRange(at, at);
      }}
      onPaste={(event) => {
        const text = event.clipboardData.getData('text/plain').trim();
        if (pointed(text, whole) === text) return;
        event.preventDefault();
        event.preventBaseUIHandler();
        type(pointed(text, whole));
      }}
      onKeyDown={(event) => {
        const field = event.currentTarget;
        const old = before.current;
        // An arrow or Enter makes a number count, and typing begins anew after it.
        if (before.current === null) seen.current = field.value;
        if (/^(Arrow(Up|Down)|Page(Up|Down)|Home|End|Enter)$/.test(event.key)) {
          before.current = null;
        }
        if (event.key !== 'Escape' || old === null || field.value === old) {
          return onKeyDown?.(event);
        }
        event.preventDefault();
        event.stopPropagation();
        field.select();
        type(old);
        field.select();
        before.current = null;
        onGiveUp?.();
      }}
    />
  );
}

interface FaderProps {
  label: string;
  hint: string;
  value: number;
  /** Marked on the track. A double click returns to it, and so does the arrow beside the number. */
  rest: number;
  min: number;
  max: number;
  step: number;
  unit?: '%' | '°' | undefined;
  /** A CSS image of what each place on the bar stands for, instead of a filled part. */
  scale?: string | undefined;
  onChange: (value: number) => void;
}

/**
 * A slider and a number that are one control. The whole bar can be grabbed, but
 * for the arrow beside the number, which a finger needs a large place for.
 */
export function Fader(props: FaderProps) {
  const { label, hint, value, rest, min, max, step, unit, scale, onChange } = props;
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const format: Intl.NumberFormatOptions = {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: false,
    ...(unit
      ? { style: 'unit', unitDisplay: 'narrow', unit: unit === '%' ? 'percent' : 'degree' }
      : {}),
  };
  const share = (rest - min) / (max - min);
  const about = useHint(hint);
  const touch = useTouchGuard(value, onChange);
  /** What the number was when someone began to type, or null while nobody does. */
  const before = useRef<number | null>(null);
  const waiting = useContext(Waiting);
  const root = useRef<HTMLDivElement>(null);
  // What a scale shows are places to choose from, and none of them is the usual one.
  const moved = !scale && Math.abs(value - rest) > step / 100;
  const back = `Reset ${label} to ${rest.toFixed(digits)}${unit ?? ''}`;
  return (
    <div className="fader" ref={root} data-hint={hint} data-moved={moved || undefined}>
      {about.note}
      <Slider.Root
        className="fader-slider"
        disabled={waiting}
        value={value}
        min={min}
        max={max}
        step={step}
        largeStep={step * 10}
        format={format}
        thumbAlignment="edge"
        onValueChange={(next, details) => touch.change(next as number, details)}
      >
        <Slider.Control
          className="fader-control"
          {...pressable}
          onDoubleClick={scale || waiting ? undefined : () => onChange(rest)}
          {...touch.handlers}
        >
          <Slider.Track className="fader-track">
            {scale ? (
              <span className="fader-scale" style={{ backgroundImage: scale }} />
            ) : (
              <>
                <Slider.Indicator className="fader-fill" />
                <span
                  className="fader-rest"
                  style={{ left: `calc(${share * 100}% + var(--thumb) * ${0.5 - share})` }}
                />
              </>
            )}
            <Slider.Thumb className="fader-thumb" aria-label={label} aria-describedby={about.id} />
          </Slider.Track>
        </Slider.Control>
        <span className="fader-label" aria-hidden="true">
          {label}
        </span>
      </Slider.Root>
      {moved && !waiting && (
        <button
          type="button"
          className="fader-back"
          aria-label={back}
          title={back}
          data-hint={back}
          onClick={() => {
            onChange(rest);
            // The arrow goes away, and leaves the focus with the bar it belongs to.
            root.current?.querySelector<HTMLElement>('input[type="range"]')?.focus();
          }}
        >
          <ArrowCounterClockwiseIcon size={13} />
        </button>
      )}
      <NumberField.Root
        value={value}
        min={min}
        max={max}
        step={step}
        locale="en"
        format={format}
        onValueChange={(next, { reason }) => {
          // Leaving the field would round a number that nobody touched.
          if (next === null || (reason === 'input-blur' && before.current === null)) return;
          if (reason === 'input-change') before.current ??= value;
          else if (reason === 'keyboard') before.current = null;
          onChange(next);
        }}
        onValueCommitted={() => {
          before.current = null;
        }}
      >
        <NumberInput
          className="number"
          aria-label={`${label}, exact value`}
          onKeyDown={({ key }) => {
            if (key === 'Enter') before.current = null;
          }}
          onGiveUp={() => {
            if (before.current !== null) onChange(before.current);
            before.current = null;
          }}
        />
      </NumberField.Root>
    </div>
  );
}

export interface Option<T extends string> {
  id: T;
  name: string;
  hint?: string;
  /** Shown instead of the name. The name stays as the accessible label. */
  face?: ReactNode;
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  /** Row of keys by default. */
  className?: string;
}

/** One of a few. Arrow keys move between them. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  className = 'keys',
}: ChoiceProps<T>) {
  const notes = useId();
  return (
    <RadioGroup
      disabled={useContext(Waiting)}
      className={className}
      aria-label={label}
      value={value}
      onValueChange={(next) => onChange(next as T)}
    >
      {options.map(({ id, name, hint, face }) => (
        <Radio.Root
          key={id}
          value={id}
          className="key"
          {...(face ? { 'aria-label': name } : {})}
          data-hint={hint}
          aria-describedby={hint && `${notes}-${id}`}
        >
          {face ?? name}
          {hint && (
            <span id={`${notes}-${id}`} hidden>
              {hint}
            </span>
          )}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}

interface ToggleProps {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function Toggle({ label, hint, checked, onChange }: ToggleProps) {
  const id = useId();
  const about = useHint(hint);
  return (
    <div className="toggle" data-hint={hint}>
      <label htmlFor={id}>{label}</label>
      {about.note}
      <Switch.Root
        id={id}
        className="switch"
        disabled={useContext(Waiting)}
        aria-describedby={about.id}
        checked={checked}
        onCheckedChange={onChange}
      >
        <Switch.Thumb className="switch-thumb" />
      </Switch.Root>
    </div>
  );
}

interface TextFieldProps {
  label: string;
  hint: string;
  value: string;
  maxLength: number;
  placeholder?: string;
  onChange: (value: string) => void;
}

export function TextField({ label, hint, onChange, ...input }: TextFieldProps) {
  const id = useId();
  const about = useHint(hint);
  return (
    <div className="text-field" data-hint={hint}>
      <label htmlFor={id}>{label}</label>
      <input
        {...input}
        id={id}
        aria-describedby={about.id}
        type="text"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
      />
      {about.note}
    </div>
  );
}

interface ButtonProps {
  label: string;
  hint?: string;
  icon?: ReactNode;
  /** Shows the icon alone. The label stays for screen readers and as a tooltip. */
  bare?: boolean;
  solid?: boolean;
  /** Greyed out and inert, but still in the tab order, so using a button never loses the focus. */
  disabled?: boolean;
  pressed?: boolean;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
  /** `detail` counts presses in quick succession. */
  onClick: (event: { detail: number }) => void;
}

/**
 * For a button that takes the place of the one that began something. The second
 * half of a double click there was not meant to end it again.
 */
export const onSinglePress =
  (action: () => void) =>
  ({ detail }: { detail: number }): void => {
    if (detail < 2) action();
  };

export function Button({
  label,
  hint,
  icon,
  bare,
  solid,
  disabled,
  pressed,
  className = '',
  ref,
  onClick,
}: ButtonProps) {
  const about = useHint(hint);
  // A bare icon says what it is in the line of hints too, for those who have no pointer.
  return (
    <button
      ref={ref}
      type="button"
      className={`button${solid ? ' button-solid' : ''}${bare ? ' button-bare' : ''} ${className}`.trim()}
      aria-disabled={disabled || undefined}
      aria-pressed={pressed}
      aria-describedby={about.id}
      data-hint={hint ?? (bare ? label : undefined)}
      onClick={disabled ? undefined : onClick}
      {...(bare ? { 'aria-label': label, title: label } : {})}
    >
      {icon}
      {bare ? null : <span>{label}</span>}
      {about.note}
    </button>
  );
}
