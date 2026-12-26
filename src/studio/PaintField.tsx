import { Popover } from '@base-ui/react/popover';
import { Slider } from '@base-ui/react/slider';
import { ArrowsLeftRightIcon } from '@phosphor-icons/react/dist/csr/ArrowsLeftRight';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { type ReactNode, useId, useRef, useState } from 'react';
import { isGradient, resolveColour } from '../doc/colour.ts';
import type { Colour, Gradient, Paint, Palette, Stop } from '../doc/types.ts';
import * as paints from '../editor/paint.ts';
import { RAMPS } from '../editor/palettes.ts';
import { HexField } from './ColourField.tsx';
import { Button, Choice, Fader, pressable, useHint } from './controls.tsx';
import { Num } from './fields.tsx';
import { Mixer } from './Mixer.tsx';
import { PopupTop } from './PopupTop.tsx';
import { useInPlace } from './useBeside.ts';

/** `held` says that more of the same is coming, as while a slider is dragged. */
type Change<T> = (value: T, held: boolean) => void;

interface ColourPickProps {
  label: string;
  value: Colour;
  palette: Palette;
  onChange: Change<Colour>;
}

/** One colour: from the palette, which it then follows, or one of its own. */
export function ColourPick({ label, value, palette, onChange }: ColourPickProps) {
  const { hex, alpha } = resolveColour(value, palette);
  const [was] = useState(value);
  const first = resolveColour(was, palette);
  // One that follows the palette goes on following it. An opacity set since then stays.
  const old = first.alpha === alpha ? was : paints.withAlpha(first.hex, alpha);
  const slots = ['paper', ...palette.inks.map((_, i) => `ink${i + 1}`)];
  return (
    <div className="colour-pick">
      <Choice<string>
        label={`${label}, from the palette`}
        className="slots"
        value={value}
        options={slots.map((slot) => ({
          id: slot,
          name: paints.colourName(slot),
          hint: `${paints.colourName(slot)}. Changes with the palette.`,
          face: <span className="chip" style={{ background: resolveColour(slot, palette).hex }} />,
        }))}
        onChange={(slot) => onChange(slot, false)}
      />
      <div className="colour">
        <span className="chip" style={{ background: hex }} />
        <HexField
          label="Own colour"
          hint="A colour that stays when the palette changes."
          value={hex}
          onChange={(next) => onChange(paints.withAlpha(next, alpha), true)}
        />
      </div>
      <Mixer
        value={hex}
        paper={palette.paper}
        before={{ hex: first.hex, same: old === value, back: () => onChange(old, false) }}
        onChange={(next, held) => onChange(paints.withAlpha(next, alpha), held)}
      />
      <Fader
        label="Opacity"
        hint="How solid this colour is. Below 100% it no longer follows the palette."
        value={Math.round(alpha * 100)}
        rest={100}
        {...{ min: 0, max: 100, step: 1, unit: '%' }}
        onChange={(next) => onChange(paints.withAlpha(hex, next / 100), true)}
      />
    </div>
  );
}

interface StopsProps {
  stops: readonly Stop[];
  palette: Palette;
  onChange: Change<readonly Stop[]>;
}

/** The colours of a gradient and where each one is reached. */
export function StopsField({ stops: given, palette, onChange }: StopsProps) {
  const stops = paints.sorted(given);
  const [chosen, setChosen] = useState(0);
  const index = Math.min(chosen, stops.length - 1);
  /** Counts the colours that were taken in hand. A stop has no name, and its place can change. */
  const [hand, setHand] = useState(0);
  const take = (i: number) => {
    setChosen(i);
    setHand((now) => now + 1);
  };
  const choose = (i: number) => i !== index && take(i);
  const stop = stops[index] as Stop;
  const bar = paints.gradientCss({ type: 'linear', angle: 0, stops }, palette);
  const start = stops[0] as Stop;
  return (
    <div className="stops">
      <fieldset className="ramps" aria-label="Gradients to start from">
        {RAMPS.map((ramp) => (
          <button
            key={ramp.id}
            type="button"
            className="ramp"
            title={`${ramp.name}. ${ramp.hint}`}
            aria-label={ramp.name}
            style={{
              backgroundImage: paints.gradientCss(
                { type: 'linear', angle: 0, stops: ramp.stops(palette, start.colour) },
                palette,
              ),
            }}
            onClick={() => {
              take(0);
              onChange(ramp.stops(palette, start.colour), false);
            }}
          />
        ))}
      </fieldset>
      <Slider.Root
        className="stops-slider"
        aria-label="Colours of the gradient"
        value={stops.map(({ at }) => Math.round(at * 1000) / 10)}
        {...{ min: 0, max: 100, step: 0.5, largeStep: 5 }}
        thumbCollisionBehavior="none"
        onValueChange={(next, { activeThumbIndex }) => {
          const at = (next as readonly number[])[activeThumbIndex];
          if (at === undefined) return;
          choose(activeThumbIndex);
          onChange(paints.setStop(stops, activeThumbIndex, { at: at / 100 }), true);
        }}
      >
        <Slider.Control className="stops-control" {...pressable}>
          <Slider.Track className="stops-track" style={{ backgroundImage: bar }}>
            {stops.map(({ colour }, i) => (
              <Slider.Thumb
                // biome-ignore lint/suspicious/noArrayIndexKey: a stop is its place in the row
                key={i}
                index={i}
                className="stops-thumb"
                data-chosen={i === index || undefined}
                aria-label={`Colour ${i + 1} of ${stops.length}, ${paints.colourName(colour)}`}
                onFocus={() => choose(i)}
                onPointerDown={() => choose(i)}
              >
                <span className="chip" style={{ background: paints.paintCss(colour, palette) }} />
              </Slider.Thumb>
            ))}
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
      <div className="stops-row">
        <Num
          label="Position"
          sign="At"
          unit="%"
          {...{ min: 0, max: 100, digits: 1 }}
          value={Math.round(stop.at * 1000) / 10}
          onCommit={(at) => {
            const next = paints.setStop(stops, index, { at: at / 100 });
            const moved = next[index] as Stop;
            const all = paints.sorted(next);
            setChosen(all.indexOf(moved));
            onChange(all, false);
          }}
        />
        <div className="row-icons">
          <Button
            bare
            label="Add a colour"
            icon={<PlusIcon size={15} />}
            disabled={stops.length >= paints.MOST_STOPS}
            onClick={() => {
              const added = paints.addStop(stops, palette);
              take(added.index);
              onChange(added.stops, false);
            }}
          />
          <Button
            bare
            label="Remove this colour"
            icon={<XIcon size={15} />}
            disabled={stops.length < 3}
            onClick={() => {
              take(Math.max(0, index - 1));
              onChange(paints.dropStop(stops, index), false);
            }}
          />
          <Button
            bare
            label="Reverse the gradient"
            icon={<ArrowsLeftRightIcon size={15} />}
            onClick={() => {
              setChosen(stops.length - 1 - index);
              onChange(paints.reversed(stops), false);
            }}
          />
        </div>
      </div>
      <ColourPick
        key={hand}
        label={`Colour ${index + 1}`}
        value={stop.colour}
        palette={palette}
        onChange={(colour, held) => onChange(paints.setStop(stops, index, { colour }), held)}
      />
    </div>
  );
}

const KINDS: readonly { id: paints.PaintKind; name: string; hint: string }[] = [
  { id: 'none', name: 'None', hint: 'Leaves this part empty.' },
  { id: 'solid', name: 'Colour', hint: 'One colour all over.' },
  { id: 'linear', name: 'Gradient', hint: 'Colours that run in one direction.' },
  { id: 'radial', name: 'Round', hint: 'Colours that run from the middle outwards.' },
];

interface FieldProps {
  label: string;
  hint: string;
  chip: string | null;
  /** In words, beside the chip. */
  says: string;
  /** The label is for screen readers alone. */
  plain?: boolean;
  extra?: ReactNode;
  children: ReactNode;
}

/** A row that shows a paint and opens what changes it. */
function PaintRow({ label, hint, chip, says, plain, extra, children }: FieldProps) {
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const { compact, place } = useInPlace(22, row);
  const about = useHint(hint);
  return (
    <div ref={row} className="pick paint" data-hint={hint} data-plain={plain || undefined}>
      <span id={id} className={plain ? 'unseen' : 'pick-label'}>
        {label}
      </span>
      {about.note}
      <Popover.Root>
        <Popover.Trigger
          className="pick-field"
          aria-labelledby={`${id} ${id}-says`}
          aria-describedby={about.id}
        >
          <span
            className="chip"
            data-none={chip === 'transparent' || undefined}
            data-mixed={chip === null || undefined}
            style={chip === null ? undefined : { background: chip }}
          />
          <span id={`${id}-says`} className="paint-says">
            {says}
          </span>
          <span className="pick-icon">
            <CaretDownIcon size={12} />
          </span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner className="popup-positioner" {...place}>
            <Popover.Popup className="popup paint-popup" data-in-place={compact || undefined}>
              <PopupTop title={label} back={compact} />
              {children}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {extra}
    </div>
  );
}

interface PaintFieldProps {
  label: string;
  hint: string;
  /** Null when the selected objects differ. */
  value: Paint | null;
  palette: Palette;
  /** Where nothing at all would make no sense. */
  needed?: boolean;
  onChange: Change<Paint>;
}

export function PaintField({ label, hint, value, palette, needed, onChange }: PaintFieldProps) {
  const paint = value ?? 'none';
  const gradient = isGradient(paint) ? paint : null;
  const turn = (part: Partial<Gradient>, held: boolean) =>
    gradient && onChange({ ...gradient, ...part }, held);
  return (
    <PaintRow
      {...{ label, hint }}
      chip={value === null ? null : paints.paintCss(paint, palette)}
      says={value === null ? 'Mixed' : paints.describe(paint)}
    >
      <Choice<paints.PaintKind>
        label="Kind"
        value={paints.kindOf(paint)}
        options={needed ? KINDS.slice(1) : KINDS}
        onChange={(kind) => onChange(paints.toKind(paint, kind, palette), false)}
      />
      {gradient && (
        <>
          <StopsField
            stops={gradient.stops}
            palette={palette}
            onChange={(stops, held) => turn({ stops }, held)}
          />
          {gradient.type === 'linear' && (
            <Fader
              label="Angle"
              hint="The direction the colours run in. 0 is from left to right, 90 from top to bottom."
              value={((Math.round(gradient.angle) % 360) + 360) % 360}
              rest={90}
              {...{ min: 0, max: 360, step: 1, unit: '°' }}
              onChange={(angle) => turn({ angle }, true)}
            />
          )}
        </>
      )}
      {!gradient && paint !== 'none' && (
        <ColourPick label={label} value={paint as Colour} {...{ palette, onChange }} />
      )}
    </PaintRow>
  );
}

interface InkFieldProps {
  label: string;
  hint: string;
  value: Colour;
  palette: Palette;
  /** One of a list, where the colour says enough and its number would say nothing. */
  plain?: boolean;
  extra?: ReactNode;
  onChange: Change<Colour>;
}

/** One colour, in a row of its own. */
export function InkField(props: InkFieldProps) {
  const { label, hint, value, palette, plain, extra, onChange } = props;
  return (
    <PaintRow
      {...{ label, hint, extra }}
      plain={plain ?? false}
      chip={paints.paintCss(value, palette)}
      says={paints.colourName(value)}
    >
      <ColourPick {...{ label, value, palette, onChange }} />
    </PaintRow>
  );
}
