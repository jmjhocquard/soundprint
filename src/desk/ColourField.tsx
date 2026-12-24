import { type ReactNode, useState } from 'react';
import { isHex } from '../doc/colour.ts';
import { useHint } from '../studio/controls.tsx';

interface ColourFieldProps {
  label: string;
  hint: string;
  /** `#rrggbb`. */
  value: string;
  onChange(hex: string): void;
  /** Beside the value. */
  extra?: ReactNode;
}

/** A colour to pick or to type. */
export function ColourField({ label, hint, value, onChange, extra }: ColourFieldProps) {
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
    <div className="colour" data-hint={hint}>
      {about.note}
      <input
        type="color"
        aria-label={`${label}, pick`}
        aria-describedby={about.id}
        value={value.slice(0, 7).toLowerCase()}
        onChange={({ target }) => onChange(target.value.toLowerCase())}
      />
      <span className="colour-name" aria-hidden="true">
        {label}
      </span>
      <input
        type="text"
        className="number"
        aria-label={`${label}, hex value`}
        aria-describedby={about.id}
        spellCheck={false}
        maxLength={7}
        value={draft ?? value.toUpperCase()}
        onChange={({ target }) => type(target.value)}
        onBlur={() => setDraft(null)}
      />
      {extra}
    </div>
  );
}
