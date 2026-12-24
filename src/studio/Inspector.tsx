import { Tabs } from '@base-ui/react/tabs';
import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';
import { LockSimpleOpenIcon } from '@phosphor-icons/react/dist/csr/LockSimpleOpen';
import { type ReactNode, useMemo, useState } from 'react';
import { familyOf } from '../art/families.ts';
import { type ClassicInkMode, INK_MODES } from '../art/types.ts';
import { contrast } from '../sheet/compose.ts';
import { FACES, type SheetNode } from '../sheet/model.ts';
import {
  CASES,
  type Colours,
  coloursOf,
  FORMATS,
  LINE_MAX,
  PALETTES,
  type Settings,
  TEMPLATES,
  TITLE_MAX,
  VOICES,
  type VoiceId,
} from '../sheet/options.ts';
import type { Typesetter } from '../sheet/typesetter.ts';
import { Button, Choice, Fader, Group, TextField, Toggle, useHint } from './controls.tsx';
import { InfoLine } from './InfoLine.tsx';
import { TemplatePlan } from './icons.tsx';
import { type Holds, isHex, presetOf } from './settings.ts';

export type Change = (patch: Partial<Settings>, key?: string) => void;

interface InspectorProps {
  settings: Settings;
  seconds: number;
  type: Typesetter | null;
  holds: Holds;
  onHolds: (holds: Holds) => void;
  onChange: Change;
  /** Small screens: the library becomes the first tab, and the panel can fold away. */
  library: ReactNode | null;
}

export function Inspector({ library, ...props }: InspectorProps) {
  const [chosen, setTab] = useState(library ? 'look' : 'form');
  // Turning a phone can take the library tab away while it is open.
  const tab = chosen === 'look' && !library ? 'form' : chosen;
  const tabs = [
    ...(library ? [['look', 'Look']] : []),
    ['form', 'Shape'],
    ['colour', 'Colour'],
    ['type', 'Words'],
    ['sheet', 'Sheet'],
  ] as [string, string][];
  return (
    <Tabs.Root
      className="inspector"
      render={<aside aria-label="Controls" />}
      value={tab}
      onValueChange={(next) => setTab(next as string)}
    >
      <Tabs.List className="tabs" aria-label="Settings" activateOnFocus>
        {tabs.map(([id, name]) => (
          <Tabs.Tab key={id} value={id} className="tab">
            {name}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      <div className="panels">
        {library && (
          <Tabs.Panel value="look" className="panel">
            {library}
          </Tabs.Panel>
        )}
        <Tabs.Panel value="form" className="panel">
          <ShapePanel {...props} />
        </Tabs.Panel>
        <Tabs.Panel value="colour" className="panel">
          <ColourPanel {...props} />
        </Tabs.Panel>
        <Tabs.Panel value="type" className="panel">
          <WordsPanel {...props} />
        </Tabs.Panel>
        <Tabs.Panel value="sheet" className="panel">
          <SheetPanel {...props} />
        </Tabs.Panel>
      </div>
      <InfoLine />
    </Tabs.Root>
  );
}

type PanelProps = Omit<InspectorProps, 'library'>;

function ShapePanel({ settings, onChange }: PanelProps) {
  const family = familyOf(settings.family);
  const { look } = presetOf(settings.preset);
  const params = family.params.filter(({ forms }) => !forms || forms.includes(settings.form));
  return (
    <>
      <Group title="System">
        <Choice
          label={`${family.name} system`}
          className="keys keys-wrap"
          value={settings.form}
          options={family.forms}
          onChange={(form) => onChange({ form })}
        />
      </Group>
      <Group title="Geometry">
        {params.map(({ id, label, hint, min, max, step, unit }) => {
          const value = settings.params[id] as number;
          const set = (next: number) =>
            onChange({ params: { ...settings.params, [id]: next } }, `param ${id}`);
          if (min === 0 && max === 1 && step === 1) {
            return (
              <Toggle
                key={id}
                label={label}
                hint={hint}
                checked={value === 1}
                onChange={(on) => set(on ? 1 : 0)}
              />
            );
          }
          const range = { min, max, step, unit };
          const rest = look.params[id] as number;
          return (
            <Fader
              key={id}
              {...range}
              label={label}
              hint={hint}
              value={value}
              rest={rest}
              onChange={set}
            />
          );
        })}
      </Group>
      {family.id !== 'score' && family.id !== 'phase' && (
        <Group title="Listening">
          <Fader
            label="Threshold"
            hint="Sound quieter than this leaves no mark."
            min={0}
            max={90}
            step={1}
            unit="%"
            value={Math.round(settings.reading.floor * 100)}
            rest={Math.round(look.reading.floor * 100)}
            onChange={(floor) =>
              onChange({ reading: { ...settings.reading, floor: floor / 100 } }, 'floor')
            }
          />
          <Fader
            label="Contrast"
            hint="High values keep only the loudest sound. Low values bring up the quiet detail."
            min={0.2}
            max={4}
            step={0.1}
            value={settings.reading.contrast}
            rest={look.reading.contrast}
            onChange={(value) =>
              onChange({ reading: { ...settings.reading, contrast: value } }, 'contrast')
            }
          />
        </Group>
      )}
    </>
  );
}

const INK_KEY: Record<ClassicInkMode, readonly [string, string, string]> = {
  one: ['Everything', 'Not used', 'Not used'],
  pitch: ['Low', 'Middle', 'High'],
  level: ['Medium', 'Loud', 'Quiet'],
  section: ['1st part', '2nd part', '3rd part'],
};

function ColourPanel({ settings, holds, onHolds, onChange }: PanelProps) {
  const colours = coloursOf(settings);
  const setColour = (next: Colours, part: string) => onChange({ colours: next }, `colour ${part}`);
  const reads = contrast(colours.paper, colours.inks[0]);
  return (
    <>
      <Group title="Palette">
        <Choice
          label="Palette"
          className="palettes"
          value={settings.colours ? ('' as Settings['palette']) : settings.palette}
          options={PALETTES.map(({ id, name, paper, inks }) => ({
            id,
            name,
            hint: name,
            face: (
              <span className="palette" style={{ background: paper }}>
                {inks.map((ink) => (
                  <span key={ink} style={{ background: ink }} />
                ))}
              </span>
            ),
          }))}
          onChange={(palette) => onChange({ palette, colours: null })}
        />
      </Group>
      <Group title="Inks follow">
        <Choice<ClassicInkMode>
          label="What decides the ink"
          value={settings.inks}
          options={INK_MODES.map(({ id, name, hint }) => ({
            id,
            hint,
            name: id === 'one' ? 'Nothing' : name,
          }))}
          onChange={(inks) => onChange({ inks })}
        />
        <div className="inks">
          <InkField
            label="Paper"
            meaning="Paper"
            value={colours.paper}
            onChange={(paper) => setColour({ ...colours, paper }, 'paper')}
          />
          {colours.inks.map((ink, index) => (
            <InkField
              // biome-ignore lint/suspicious/noArrayIndexKey: ink numbers are their identity
              key={index}
              label={`Ink ${index + 1}`}
              meaning={INK_KEY[settings.inks][index] as string}
              value={ink}
              onChange={(value) =>
                setColour(
                  {
                    ...colours,
                    inks: colours.inks.map((old, i) =>
                      i === index ? value : old,
                    ) as unknown as Colours['inks'],
                  },
                  String(index),
                )
              }
            />
          ))}
        </div>
        {reads < 3 && (
          <p className="caution" role="status">
            Ink 1 prints the words. At {reads.toFixed(1)}:1 against this paper they are hard to
            read.
          </p>
        )}
        <Toggle
          label="Overprint"
          hint="Inks mix where they overlap, as they do on a press."
          checked={settings.overprint}
          onChange={(overprint) => onChange({ overprint })}
        />
      </Group>
      <Hold
        on={holds.colour}
        what="colours"
        hint="Choosing another preset changes its form and leaves these colours alone."
        onChange={(colour) => onHolds({ ...holds, colour })}
      />
    </>
  );
}

interface InkFieldProps {
  label: string;
  /** What prints in this ink. */
  meaning: string;
  value: string;
  onChange: (value: string) => void;
}

function InkField({ label, meaning, value, onChange }: InkFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (text: string) => {
    setDraft(text);
    const hex = text.trim().startsWith('#') ? text.trim() : `#${text.trim()}`;
    if (isHex(hex)) onChange(hex.toUpperCase());
  };
  const hint = `${label}: ${meaning}. Pick a colour or type its hex value.`;
  const about = useHint(hint);
  return (
    <div className="ink" data-hint={hint}>
      {about.note}
      <input
        type="color"
        aria-label={`${label} colour`}
        aria-describedby={about.id}
        value={value.toLowerCase()}
        onChange={(event) => onChange(event.target.value.toUpperCase())}
      />
      <span className="ink-role">{meaning}</span>
      <input
        type="text"
        className="number"
        aria-label={`${label} hex value`}
        aria-describedby={about.id}
        spellCheck={false}
        maxLength={7}
        value={draft ?? value}
        onChange={(event) => commit(event.target.value)}
        onBlur={() => setDraft(null)}
      />
    </div>
  );
}

function WordsPanel({ settings, type, holds, onHolds, onChange }: PanelProps) {
  const sample = Array.from(settings.title.trim() || 'Untitled')
    .slice(0, 9)
    .join('');
  return (
    <>
      <Group title="Words">
        <TextField
          label="Title"
          hint="Empty leaves the sheet untitled."
          value={settings.title}
          maxLength={TITLE_MAX}
          onChange={(title) => onChange({ title }, 'title')}
        />
        <TextField
          label="Artist"
          hint="First line of the captions."
          value={settings.artist}
          maxLength={LINE_MAX}
          onChange={(artist) => onChange({ artist }, 'artist')}
        />
        <TextField
          label="Note"
          hint="Second line of the captions. A date, a label, a catalogue number."
          value={settings.note}
          maxLength={LINE_MAX}
          onChange={(note) => onChange({ note }, 'note')}
        />
        <Toggle
          label="Print the measurements"
          hint="Length, channels, peak, RMS, attacks and pulse, all measured from this sound."
          checked={settings.facts}
          onChange={(facts) => onChange({ facts })}
        />
      </Group>
      <Group title="Title face">
        <Choice<VoiceId>
          label="Title face"
          className="voices"
          value={settings.voice}
          options={VOICES.map(({ id, name, note }) => ({
            id,
            name,
            hint: `${name}. ${note}.`,
            face: type ? <Specimen type={type} voice={id} text={sample} /> : name,
          }))}
          onChange={(voice) => onChange({ voice })}
        />
        <Choice
          label="Title case"
          value={settings.titleCase}
          options={CASES}
          onChange={(titleCase) => onChange({ titleCase })}
        />
        <Fader
          label="Size"
          hint="Share of the largest size that fits this layout."
          min={30}
          max={100}
          step={1}
          unit="%"
          value={settings.titleSize}
          rest={100}
          onChange={(titleSize) => onChange({ titleSize }, 'title size')}
        />
      </Group>
      <Hold
        on={holds.type}
        what="type"
        hint="Choosing another preset leaves the title face, its size and the layout alone."
        onChange={(hold) => onHolds({ ...holds, type: hold })}
      />
    </>
  );
}

/** The title set in one of the faces, from the same outlines the sheet uses. */
function Specimen({ type, voice, text }: { type: Typesetter; voice: VoiceId; text: string }) {
  const { node, width } = useMemo(() => {
    const { cap, tracking } = FACES[voice];
    const size = 15 / cap;
    const line = type.line(text, voice, size, tracking);
    return {
      node: line.place([1, 0, 0, 1, 1, 21], 'currentColor') as SheetNode,
      width: line.width,
    };
  }, [type, voice, text]);
  return (
    <svg className="specimen" viewBox={`0 0 ${Math.max(96, width + 2)} 30`} aria-hidden="true">
      {node.kind === 'path' ? (
        <path d={node.d} fill="currentColor" />
      ) : (
        <text x="1" y="21" fontSize="20" fill="currentColor">
          {text}
        </text>
      )}
    </svg>
  );
}

function SheetPanel({ settings, seconds, onChange }: PanelProps) {
  const { from, to } = settings.range;
  const least = Math.max(0.01 * seconds, 0.05);
  const toTenth = (value: number) => Math.round(value * 10) / 10;
  return (
    <>
      <Group title="Layout">
        <Choice
          label="Layout"
          className="plans"
          value={settings.template}
          options={TEMPLATES.map(({ id, name, hint }) => ({
            id,
            name,
            hint,
            face: (
              <>
                <TemplatePlan id={id} />
                <span>{name}</span>
              </>
            ),
          }))}
          onChange={(template) => onChange({ template })}
        />
      </Group>
      <Group title="Format">
        <Choice
          label="Format"
          className="formats"
          value={settings.format}
          options={FORMATS.map(({ id, name, note, ratio }) => ({
            id,
            name: `${name}, ${note}`,
            hint: `${note}. SVG and PDF come out at this size.`,
            face: (
              <>
                <span
                  className="format-shape"
                  style={{
                    aspectRatio: settings.landscape ? ratio : 1 / ratio,
                    [settings.landscape ? 'width' : 'height']: 22,
                  }}
                />
                <span>{name}</span>
              </>
            ),
          }))}
          onChange={(format) => onChange({ format })}
        />
        <Choice
          label="Orientation"
          value={settings.landscape ? 'landscape' : 'portrait'}
          options={[
            { id: 'portrait', name: 'Portrait' },
            { id: 'landscape', name: 'Landscape' },
          ]}
          onChange={(way) => onChange({ landscape: way === 'landscape' })}
        />
      </Group>
      <Group title="Passage, in seconds">
        <Fader
          label="Start"
          hint="Where the drawn passage begins."
          min={0}
          max={toTenth(seconds)}
          step={0.1}
          value={toTenth(from * seconds)}
          rest={0}
          onChange={(value) =>
            onChange(
              { range: { from: Math.max(0, Math.min(to - least / seconds, value / seconds)), to } },
              'range',
            )
          }
        />
        <Fader
          label="End"
          hint="Where the drawn passage ends."
          min={0}
          max={toTenth(seconds)}
          step={0.1}
          value={toTenth(to * seconds)}
          rest={toTenth(seconds)}
          onChange={(value) => {
            // The last tenth stands for the very end, which is rarely a round number.
            const end = value >= toTenth(seconds) ? 1 : value / seconds;
            onChange(
              { range: { from, to: Math.min(1, Math.max(from + least / seconds, end)) } },
              'range',
            );
          }}
        />
      </Group>
    </>
  );
}

interface HoldProps {
  on: boolean;
  what: string;
  onChange: (on: boolean) => void;
  hint: string;
}

function Hold({ on, what, hint, onChange }: HoldProps) {
  return (
    <Button
      className="hold"
      label={`Keep ${what} across presets`}
      hint={hint}
      icon={on ? <LockSimpleIcon size={16} weight="fill" /> : <LockSimpleOpenIcon size={16} />}
      pressed={on}
      onClick={() => onChange(!on)}
    />
  );
}
