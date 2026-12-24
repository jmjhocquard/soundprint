import { NumberField } from '@base-ui/react/number-field';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import { DiceThreeIcon } from '@phosphor-icons/react/dist/csr/DiceThree';
import { useEffect, useRef, useState } from 'react';
import { FAMILIES, type FamilyId, familyOf } from '../art/families.ts';
import { drawSheet } from '../render/canvas.ts';
import { compose } from '../sheet/compose.ts';
import { type Settings, sheetSize } from '../sheet/options.ts';
import { type Preset, presetsOf } from '../sheet/presets.ts';
import type { Typesetter } from '../sheet/typesetter.ts';
import { Button, Choice, useHint } from './controls.tsx';
import type { Drawing } from './drawing.ts';
import { FamilyGlyph } from './icons.tsx';
import { applyPreset, type Holds, presetOf, SEED_MAX } from './settings.ts';
import type { Source } from './sources.ts';
import { requestFor } from './useArtwork.ts';

const SEED_HINT =
  '0 is the preset itself. Every other number always gives the same variation of it.';

interface LibraryProps {
  source: Source | null;
  settings: Settings;
  holds: Holds;
  drawing: Drawing | null;
  type: Typesetter | null;
  /** True when a control has moved since the preset or variation was chosen. */
  edited: boolean;
  onPreset: (id: string) => void;
  onVariation: (seed: number) => void;
}

export function Library({ settings, edited, onPreset, onVariation, ...drawn }: LibraryProps) {
  const family = familyOf(settings.family);
  const presets = presetsOf(settings.family);
  const hintOf = ({ look }: Preset) => family.forms.find(({ id }) => id === look.form)?.hint;
  const about = useHint(SEED_HINT);
  return (
    <div className="library">
      <Choice<FamilyId>
        label="Artwork family"
        className="families"
        value={settings.family}
        options={FAMILIES.map(({ id, name, hint }) => ({
          id: id as FamilyId,
          name,
          hint,
          face: (
            <>
              <FamilyGlyph id={id as FamilyId} />
              <span>{name}</span>
            </>
          ),
        }))}
        onChange={(id) => onPreset((presetsOf(id)[0] as Preset).id)}
      />
      <p className="family-hint">{family.hint}</p>
      <RadioGroup
        // A new group for each family, so the Tab key finds its chosen preset.
        key={family.id}
        className="presets"
        aria-label={`${family.name} presets`}
        value={settings.preset}
        onValueChange={(id) => onPreset(id as string)}
      >
        {presets.map((preset) => (
          <Radio.Root
            key={preset.id}
            value={preset.id}
            className="preset"
            aria-label={preset.name}
            data-hint={hintOf(preset)}
            aria-describedby={`about-${preset.id}`}
          >
            <span id={`about-${preset.id}`} hidden>
              {hintOf(preset)}
            </span>
            <Thumb preset={preset} settings={settings} {...drawn} />
            <span className="preset-name">{preset.name}</span>
          </Radio.Root>
        ))}
      </RadioGroup>
      <div className="variation">
        <span className="variation-label" id="variation-label">
          Variation
        </span>
        <NumberField.Root
          value={settings.seed}
          min={0}
          max={SEED_MAX}
          step={1}
          locale="en"
          format={{ useGrouping: false }}
          onValueChange={(seed) => seed !== null && onVariation(Math.round(seed))}
        >
          <NumberField.Input
            className="number"
            aria-labelledby="variation-label"
            aria-describedby={about.id}
            data-hint={SEED_HINT}
          />
          {about.note}
        </NumberField.Root>
        <Button
          bare
          label="New variation"
          hint="Moves the shape controls, by a new number you can come back to."
          icon={<DiceThreeIcon size={18} />}
          onClick={() => onVariation(1 + Math.floor(Math.random() * SEED_MAX))}
        />
        <Button
          bare
          label={`Return to ${presetOf(settings.preset).name}`}
          hint="Puts the shape controls back to the preset."
          icon={<ArrowCounterClockwiseIcon size={18} />}
          disabled={settings.seed === 0 && !edited}
          onClick={() => onVariation(0)}
        />
      </div>
    </div>
  );
}

const THUMB_WIDTH = 104;

interface ThumbProps
  extends Pick<LibraryProps, 'source' | 'settings' | 'holds' | 'drawing' | 'type'> {
  preset: Preset;
}

/** The preset drawn from the open sound, with the current words and format. */
function Thumb({ preset, source, settings, holds, drawing, type }: ThumbProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const look = applyPreset(settings, preset.id, holds);
  const key = `${source?.id} ${JSON.stringify(look)}`;
  const latest = useRef(look);
  latest.current = look;
  const { width, height } = sheetSize(settings.format, settings.landscape);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for every setting in `latest`
  useEffect(() => {
    if (!source || !drawing || !type) return;
    let live = true;
    // Waits for a pause, so dragging a control does not redraw every thumbnail.
    const timer = setTimeout(
      async () => {
        const wanted = latest.current;
        const layout = compose(wanted, source.map, source.name, type);
        const layers = await drawing
          .draw(`thumb ${preset.id}`, source.id, requestFor(wanted, layout))
          .catch(() => null);
        const element = canvas.current;
        if (!live || !layers || !element) return;
        const scale = (THUMB_WIDTH * Math.min(3, window.devicePixelRatio * 1.5)) / layout.width;
        element.width = Math.round(layout.width * scale);
        element.height = Math.round(layout.height * scale);
        const context = element.getContext('2d');
        context?.scale(scale, scale);
        if (context) drawSheet(context, { ...layout, layers }, { paper: true });
        setReady(true);
      },
      ready ? 350 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, drawing, type, preset.id]);

  return (
    <span className="thumb" style={{ aspectRatio: `${width} / ${height}` }}>
      <canvas ref={canvas} data-ready={ready} />
    </span>
  );
}
