import { useId, useState } from 'react';
import { isHex } from '../doc/colour.ts';
import { useHint } from './controls.tsx';

interface HexFieldProps {
  label: string;
  hint: string;
  /** `#rrggbb`. */
  value: string;
  onChange(hex: string): void;
}

interface Draft {
  text: string;
  /** The colour there was when the field was left with something that is no code. */
  left: string | null;
}

/** `#rrggbb` for what somebody typed, or null. `#abc` is short for `#aabbcc`. */
export function codeOf(text: string): string | null {
  const bare = text.trim().replace(/^#/, '');
  const hex = `#${/^[\da-f]{3}$/i.test(bare) ? bare.replace(/./g, '$&$&') : bare}`;
  return isHex(hex) && hex.length === 7 ? hex.toLowerCase() : null;
}

/** The name of a colour and its code, which can be typed or pasted. */
export function HexField({ label, hint, value, onChange }: HexFieldProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const about = useHint(hint);
  const help = useId();
  // The colour was changed in another way, so what was wrong no longer matters.
  if (draft?.left && draft.left !== value) setDraft(null);
  const wrong = !!draft?.left;
  const type = (text: string) => {
    setDraft({ text, left: null });
    const hex = codeOf(text);
    if (hex) onChange(hex);
  };
  return (
    <>
      {about.note}
      <span className="colour-name" aria-hidden="true">
        {label}
      </span>
      <input
        type="text"
        className="number"
        data-hint={hint}
        aria-label={`${label}, hex value`}
        aria-describedby={wrong ? `${help} ${about.id}` : about.id}
        aria-invalid={wrong || undefined}
        spellCheck={false}
        maxLength={7}
        value={draft?.text ?? value.toUpperCase()}
        onChange={({ target }) => type(target.value)}
        onBlur={({ target: { value: text } }) =>
          setDraft(text.trim() && !codeOf(text) ? { text, left: value } : null)
        }
      />
      {wrong && (
        <p id={help} className="colour-wrong" role="alert">
          Six digits from 0 to F, such as A1B2C3.
        </p>
      )}
    </>
  );
}

/** A colour to pick with what the system has for it, or to type. */
export function ColourField(props: HexFieldProps) {
  const { label, value, onChange } = props;
  return (
    <div className="colour">
      <input
        type="color"
        aria-label={`${label}, pick`}
        value={value.slice(0, 7).toLowerCase()}
        onChange={({ target }) => onChange(target.value.toLowerCase())}
      />
      <HexField {...props} />
    </div>
  );
}
