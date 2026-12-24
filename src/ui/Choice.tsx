import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { type ReactNode, useId } from 'react';

interface Props<Id extends string | number> {
  label: string;
  /** Shown beside the label, for choices whose options have no visible text. */
  readout?: string;
  value: Id;
  options: readonly { id: Id; name: string }[];
  onChange: (id: Id) => void;
  className: string;
  children: (option: { id: Id; name: string }) => ReactNode;
}

/** One choice that always has a value. Arrow keys move through the options. */
export function Choice<Id extends string | number>({
  label,
  readout,
  value,
  options,
  onChange,
  className,
  children,
}: Props<Id>) {
  const labelId = useId();
  return (
    <div className="group">
      <div className="group-head">
        <span className="label" id={labelId}>
          {label}
        </span>
        {readout && <span className="value">{readout}</span>}
      </div>
      <RadioGroup
        aria-labelledby={labelId}
        className={`choice ${className}`}
        value={value}
        onValueChange={(next) => onChange(next)}
      >
        {options.map((option) => (
          <Radio.Root
            key={option.id}
            value={option.id}
            aria-label={option.name}
            className="option"
            title={readout ? option.name : undefined}
          >
            {children(option)}
          </Radio.Root>
        ))}
      </RadioGroup>
    </div>
  );
}
