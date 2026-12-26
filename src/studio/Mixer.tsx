import { EyedropperIcon } from '@phosphor-icons/react/dist/csr/Eyedropper';
import { useState } from 'react';
import type { Triple } from '../doc/colour.ts';
import { contrast, fromHsl, fromOklch, toHex, toHsl, toOklch, toRgb } from '../doc/colour.ts';
import { Button, Choice, Fader } from './controls.tsx';
import { plainOn } from './plates.ts';

type Model = 'oklch' | 'hsl' | 'rgb';

interface Part {
  name: string;
  hint: string;
  max: number;
  step: number;
  unit?: '%' | '°';
  /** From what is shown to what is counted with. */
  by: number;
}

interface Space {
  name: string;
  hint: string;
  from(hex: string): Triple;
  to(value: Triple): { hex: string; clipped: boolean };
  parts: readonly [Part, Part, Part];
  /** The colour that the hue bar goes round with. In a dark one no hue could be told from another. */
  round?: Triple;
}

const PERCENT = { max: 100, step: 1, unit: '%', by: 100 } as const;
const HUE = { name: 'Hue', max: 360, step: 1, unit: '°', by: 1 } as const;

const SPACES: Record<Model, Space> = {
  oklch: {
    name: 'OKLCH',
    hint: 'By eye: equal steps look equal, and a hue keeps its lightness.',
    from: toOklch,
    to: fromOklch,
    round: [0.72, 0.13, 0],
    parts: [
      { ...PERCENT, name: 'Lightness', hint: 'How light the colour looks.' },
      {
        ...{ name: 'Strength', max: 0.37, step: 0.01, by: 1 },
        hint: 'From grey to as strong as a screen can show, which depends on hue and lightness.',
      },
      { ...HUE, hint: 'Red at about 30, green at 140, blue at 260.' },
    ],
  },
  hsl: {
    name: 'HSL',
    hint: 'As in most design programs.',
    from: toHsl,
    to: (value) => ({ hex: fromHsl(value), clipped: false }),
    round: [0, 0.75, 0.55],
    parts: [
      { ...HUE, hint: 'Red at 0, green at 120, blue at 240.' },
      { ...PERCENT, name: 'Saturation', hint: 'From grey to pure.' },
      { ...PERCENT, name: 'Lightness', hint: 'From black through the colour to white.' },
    ],
  },
  rgb: {
    name: 'RGB',
    hint: 'The amounts of light on a screen.',
    from: toRgb,
    to: (value) => ({ hex: toHex(value), clipped: false }),
    parts: [
      { name: 'Red', hint: 'Red light, 0 to 255.', max: 255, step: 1, by: 255 },
      { name: 'Green', hint: 'Green light, 0 to 255.', max: 255, step: 1, by: 255 },
      { name: 'Blue', hint: 'Blue light, 0 to 255.', max: 255, step: 1, by: 255 },
    ],
  },
};
const MODELS = (Object.keys(SPACES) as Model[]).map((id) => ({
  ...{ id, name: SPACES[id].name, hint: SPACES[id].hint },
}));

/**
 * What the bar shows: the colour as it would be with this one part at every
 * place. The hue bar shows hues, whatever the colour is.
 */
function scaleOf({ to, parts, round }: Space, value: Triple, index: number): string {
  const { name, max, by } = parts[index] as Part;
  const base = (name === HUE.name && round) || value;
  const stops = Array.from({ length: 13 }, (_, i) => {
    const at = [...base] as [number, number, number];
    at[index] = ((i / 12) * max) / by;
    return to(at).hex;
  });
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

interface Dropper {
  open(): Promise<{ sRGBHex: string }>;
}
/** Only some browsers can pick a colour from anywhere on the screen. */
const dropper = (): (new () => Dropper) | undefined =>
  (globalThis as { EyeDropper?: new () => Dropper }).EyeDropper;

/** Kept for the next colour, since a person who works in one way goes on in it. */
let last: Model = 'oklch';

interface MixerProps {
  /** `#rrggbb`. */
  value: string;
  /** Says how well it can be read on this. */
  paper?: string | undefined;
  /** What to go back to, where the code of a colour does not say all of it. */
  before?: Before;
  onChange(hex: string, held: boolean): void;
}

interface Before {
  hex: string;
  /** There is nothing to go back from. */
  same: boolean;
  back(): void;
}

/** Mixes one colour, part by part. */
export function Mixer({ value, paper, before, onChange }: MixerProps) {
  const [model, setModel] = useState<Model>(last);
  /**
   * The numbers behind the present colour. Grey has no hue and black no
   * strength, so without them a slider would forget where the others were.
   */
  const [held, setHeld] = useState<{ model: Model; hex: string; at: Triple } | null>(null);
  /** The colour as it was when this was opened. */
  const [first] = useState(value);
  const was = before?.hex ?? first;
  const same = before?.same ?? was === value;
  const back = before?.back ?? (() => onChange(was, false));
  const space = SPACES[model];
  const at = held?.model === model && held.hex === value ? held.at : space.from(value);
  const { clipped } = space.to(at);
  const Eye = dropper();
  return (
    <div className="mixer">
      <div className="mixer-head">
        <Choice<Model>
          label="Colour model"
          value={model}
          options={MODELS}
          onChange={(next) => {
            last = next;
            setModel(next);
          }}
        />
        {Eye && (
          <Button
            bare
            label="Pick a colour from the screen"
            icon={<EyedropperIcon size={16} />}
            onClick={() =>
              new Eye().open().then(
                ({ sRGBHex }) => onChange(sRGBHex.slice(0, 7).toLowerCase(), false),
                // Escape is no mistake.
                () => {},
              )
            }
          />
        )}
      </div>
      <div className="mixer-pair">
        <button
          type="button"
          style={{ color: plainOn(was), background: was }}
          aria-label={`Back to ${was}, as it was`}
          aria-disabled={same}
          onClick={same ? undefined : back}
        >
          {same ? '' : 'Before'}
        </button>
        <span style={{ color: plainOn(value), background: value }}>{value.toUpperCase()}</span>
      </div>
      {space.parts.map(({ name, hint, max, step, unit, by }, i) => (
        <Fader
          key={name}
          label={name}
          hint={hint}
          value={Math.min(max, Math.round(((at[i] as number) * by) / step) * step)}
          rest={0}
          {...{ min: 0, max, step, unit }}
          scale={scaleOf(space, at, i)}
          onChange={(next) => {
            const to = [...at] as [number, number, number];
            to[i] = next / by;
            const { hex } = space.to(to);
            setHeld({ model, hex, at: to });
            onChange(hex, true);
          }}
        />
      ))}
      <p className="mixer-note" role="status">
        {clipped
          ? 'Stronger than a screen can show. The nearest one that can be shown is used.'
          : paper && paper !== value
            ? sayContrast(contrast(value, paper))
            : ''}
      </p>
    </div>
  );
}

function sayContrast(ratio: number): string {
  const said = `${Math.floor(ratio * 10) / 10} to 1 on the paper.`;
  if (ratio >= 4.5) return `${said} Small words can be read.`;
  return ratio >= 3 ? `${said} Only large words can be read.` : `${said} Too close for words.`;
}
