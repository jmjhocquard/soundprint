import { useState } from 'react';
import { isHex } from '../doc/colour.ts';
import { useHint } from '../studio/controls.tsx';

interface HexFieldProps {
  label: string;
  hint: string;
  /** `#rrggbb`. */
  value: string;
  onChange(hex: string): void;
}

/** The name of a colour and its code, which can be typed or pasted. */
export function HexField({ label, hint, value, onChange }: HexFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const about = useHint(hint);
  const type = (text: string) => {
    setDraft(text);
    const bare = text.trim().replace(/^#/, '');
    // `#abc` is short for `#aabbcc`.
    const hex = `#${/^[\da-f]{3}$/i.test(bare) ? bare.replace(/./g, '$&$&') : bare}`;
    if (isHex(hex) && hex.length === 7) onChange(hex.toLowerCase());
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
        aria-describedby={about.id}
        spellCheck={false}
        maxLength={7}
        value={draft ?? value.toUpperCase()}
        onChange={({ target }) => type(target.value)}
        onBlur={() => setDraft(null)}
      />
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
