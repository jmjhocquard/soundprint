import { Menu } from '@base-ui/react/menu';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useId, useMemo } from 'react';
import { FEATURE_IDS, FEATURES, type FeatureId } from '../../art/features.ts';
import { type Combine, follow, type Mapping } from '../../art/mapping.ts';
import { Passage } from '../../art/passage.ts';
import type { ArtObject } from '../../doc/types.ts';
import * as steer from '../../editor/mappings.ts';
import { Button, Fader, Toggle } from '../controls.tsx';
import { Num, Pick, Section } from '../fields.tsx';
import type { Session } from '../session.ts';

interface SteeringProps {
  session: Session;
  objects: readonly ArtObject[];
  /** What the document gives an artwork that has no sound or passage of its own. */
  usual: { sound: string | undefined; range: ArtObject['range'] };
  /** The setting whose steering is unfolded. */
  open: string | null;
  onOpen(target: string | null): void;
  edit(label: string, change: (object: ArtObject) => ArtObject, gesture?: string): void;
}

/** Joins what is measured in the sound to what is drawn. */
export function Steering({ session, objects, usual, open, onOpen, edit }: SteeringProps) {
  const [first] = objects as readonly [ArtObject, ...ArtObject[]];
  const targets = steer.targetsOf(first.family, first.form);
  const mapped = steer.mappingsOf(first);
  const free = targets.filter(({ id }) => !mapped.some(({ target }) => target.id === id));
  const map = session.sound(first.sound ?? usual.sound)?.map;
  const range = first.range ?? usual.range;
  const [from, to] = [range?.from ?? 0, range?.to ?? 1];
  const passage = useMemo(() => map && new Passage(map, { from, to }), [map, from, to]);
  if (targets.length === 0) return null;
  const groups = [
    { name: 'Settings', items: free.filter(({ kind }) => kind === 'setting') },
    { name: 'Finished marks', items: free.filter(({ kind }) => kind === 'mark') },
  ].filter(({ items }) => items.length > 0);
  return (
    <Section part="Sound" title="Follows the sound">
      {mapped.length === 0 && (
        <p className="quiet">
          Let a measurement of the sound change the drawing along the way, such as thicker lines
          where it is loud.
        </p>
      )}
      {mapped.map(({ target, mapping }) => (
        <Steered
          key={target.id}
          {...{ target, mapping, passage }}
          open={open === target.id}
          onOpen={(on) => onOpen(on ? target.id : null)}
          onDrop={() =>
            edit(`Stop steering ${target.name.toLowerCase()}`, (o) =>
              steer.dropMapping(o, target.id),
            )
          }
          onChange={(part, gesture) =>
            edit(
              `Steer ${target.name.toLowerCase()}`,
              (o) => steer.setMapping(o, target.id, part),
              gesture && `steer ${target.id} ${gesture}`,
            )
          }
        />
      ))}
      {free.length > 0 && (
        <Menu.Root>
          <Menu.Trigger className="button hold">
            <PlusIcon size={14} />
            Let the sound steer
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner className="popup-positioner" sideOffset={4} align="end">
              <Menu.Popup className="popup menu">
                {groups.map(({ name, items }) => (
                  <Menu.Group key={name}>
                    <Menu.GroupLabel className="menu-label">{name}</Menu.GroupLabel>
                    {items.map(({ id, name: called, hint }) => (
                      <Menu.Item
                        key={id}
                        className="menu-item"
                        onClick={() => {
                          edit(`Steer ${called.toLowerCase()}`, (o) => steer.addMapping(o, id));
                          onOpen(id);
                        }}
                      >
                        <strong>{called}</strong>
                        <span>{hint}</span>
                      </Menu.Item>
                    ))}
                  </Menu.Group>
                ))}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      )}
    </Section>
  );
}

const MEASURES = [
  { options: FEATURE_IDS.map((id) => ({ id: id as FeatureId, name: FEATURES[id].name })) },
];
const SECONDS = [
  { options: [{ id: 'none' as const, name: 'Nothing' }] },
  ...MEASURES.map((group) => ({ name: 'Measured in the sound', ...group })),
];
const COMBINES = [{ options: steer.COMBINES }];

interface SteeredProps {
  target: steer.Target;
  mapping: Mapping;
  passage: Passage | undefined;
  open: boolean;
  onOpen(open: boolean): void;
  onDrop(): void;
  onChange(part: Partial<Mapping>, gesture?: string): void;
}

function Steered(props: SteeredProps) {
  const { target, mapping, passage, open, onOpen, onDrop, onChange } = props;
  const id = useId();
  const { from, with: second, input, output, off = false } = mapping;
  const digits = target.step >= 1 ? 0 : target.step >= 0.1 ? 1 : 2;
  const shown = (share: number) => Number(steer.fromShare(target, share).toFixed(digits));
  const span = (key: 'input' | 'output', end: 0 | 1, value: number): Partial<Mapping> => {
    const [low, high] = mapping[key];
    return { [key]: end === 0 ? [value, high] : [low, value] };
  };
  const percent = (label: string, hint: string, end: 0 | 1) => (
    <Num
      {...{ label, hint }}
      value={Math.round(input[end] * 100)}
      unit="%"
      digits={0}
      min={end === 0 ? 0 : Math.round(input[0] * 100)}
      max={end === 0 ? Math.round(input[1] * 100) : 100}
      onCommit={(value) => onChange(span('input', end, value / 100))}
    />
  );
  return (
    <section className="steered" aria-labelledby={id} data-off={off || undefined}>
      <div className="steered-head">
        <button type="button" id={id} aria-expanded={open} onClick={() => onOpen(!open)}>
          <CaretRightIcon size={11} weight="bold" />
          <span>{target.name}</span>
          <span className="steered-from">{FEATURES[from].name}</span>
        </button>
        <Button
          bare
          label={`Stop steering ${target.name.toLowerCase()}`}
          icon={<XIcon size={13} />}
          onClick={onDrop}
        />
      </div>
      <Curve {...{ mapping, passage }} />
      {open && (
        <div className="steered-body">
          <p className="quiet">
            {off ? 'Turned off. The setting itself counts.' : steer.sayMapping(target, mapping)}
          </p>
          <Pick<FeatureId>
            label="Follow"
            hint={FEATURES[from].hint}
            value={from}
            groups={MEASURES}
            onChange={(next) => onChange({ from: next })}
          />
          <div className="nums">
            {([0, 1] as const).map((end) => (
              <Num
                key={end}
                label={end === 0 ? 'When low' : 'When high'}
                hint={`${target.name} where the measurement is at its ${end === 0 ? 'lowest' : 'highest'}.`}
                value={shown(output[end])}
                {...{ unit: target.unit, digits, step: target.step }}
                {...{ min: target.min, max: target.max }}
                onCommit={(value) => onChange(span('output', end, steer.toShare(target, value)))}
              />
            ))}
          </div>
          <Toggle
            label="Other way round"
            hint="A high measurement then does what a low one did."
            checked={mapping.invert}
            onChange={(invert) => onChange({ invert })}
          />
          <Fader
            label="Smoothing"
            hint="Evens out quick changes. At zero every detail counts."
            value={Math.round(mapping.smooth * 100)}
            rest={target.kind === 'mark' ? 20 : 50}
            {...{ min: 0, max: 100, step: 1, unit: '%' }}
            onChange={(value) => onChange({ smooth: value / 100 }, 'smooth')}
          />
          <Fader
            label="Curve"
            hint="Below zero small values already do much, as on a logarithmic scale. Above it only high ones do."
            value={mapping.curve}
            rest={0}
            {...{ min: -1, max: 1, step: 0.05 }}
            onChange={(curve) => onChange({ curve }, 'curve')}
          />
          <details className="steered-more">
            <summary>Finer control</summary>
            <div className="steered-body">
              <div className="nums">
                {percent('Starts at', 'Below this nothing changes any more.', 0)}
                {percent('Ends at', 'Above this nothing changes any more.', 1)}
              </div>
              <Fader
                label="Gate"
                hint="A measurement below this counts as zero."
                value={Math.round(mapping.threshold * 100)}
                rest={0}
                {...{ min: 0, max: 100, step: 1, unit: '%' }}
                onChange={(value) => onChange({ threshold: value / 100 }, 'threshold')}
              />
              <Fader
                label="Steps"
                hint="Jumps between so many values. At zero it changes smoothly."
                value={mapping.steps}
                rest={0}
                {...{ min: 0, max: 16, step: 1 }}
                onChange={(steps) => onChange({ steps }, 'steps')}
              />
              <Pick<FeatureId | 'none'>
                label="Together with"
                hint="A second measurement, joined to the first."
                value={second?.from ?? 'none'}
                groups={SECONDS}
                onChange={(next) =>
                  onChange({
                    with:
                      next === 'none' ? undefined : { from: next, how: second?.how ?? 'multiply' },
                  })
                }
              />
              {second && (
                <Pick<Combine>
                  label="Joined"
                  hint={steer.COMBINES.find((one) => one.id === second.how)?.hint ?? ''}
                  value={second.how}
                  groups={COMBINES}
                  onChange={(how) => onChange({ with: { ...second, how } })}
                />
              )}
              <Toggle
                label="On"
                hint="Off keeps all of this for later."
                checked={!off}
                onChange={(on) => onChange({ off: on ? undefined : true })}
              />
            </div>
          </details>
        </div>
      )}
    </section>
  );
}

const [WIDE, TALL, POINTS] = [240, 26, 160];

/** What the mapping gives from the start of the passage to its end. */
function Curve({ mapping, passage }: Pick<SteeredProps, 'mapping' | 'passage'>) {
  const line = useMemo(() => {
    if (!passage) return '';
    const at = follow(mapping, passage);
    return Array.from({ length: POINTS }, (_, i) => {
      const share = i / (POINTS - 1);
      const y = 1 + (1 - at(share)) * (TALL - 2);
      return `${i ? 'L' : 'M'}${(share * WIDE).toFixed(1)} ${y.toFixed(1)}`;
    }).join('');
  }, [mapping, passage]);
  return (
    <svg
      className="steered-curve"
      viewBox={`0 0 ${WIDE} ${TALL}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={line} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
