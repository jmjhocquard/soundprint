import { Menu } from '@base-ui/react/menu';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useEffect, useId, useMemo, useRef } from 'react';
import { FEATURE_IDS, FEATURES, type FeatureId } from '../../art/features.ts';
import { type Combine, follow, heardBy, type Mapping } from '../../art/mapping.ts';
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
  /** Where the playhead is, as a share of the passage of the sheet. */
  moment(): number;
  /** The setting whose steering is unfolded. */
  open: string | null;
  onOpen(target: string | null): void;
  edit(label: string, change: (object: ArtObject) => ArtObject, gesture?: string): void;
}

/** Joins what is measured in the sound to what is drawn. */
export function Steering(props: SteeringProps) {
  const { session, objects, usual, moment, open, onOpen, edit } = props;
  const [first] = objects as readonly [ArtObject, ...ArtObject[]];
  const targets = steer.targetsOf(first.family, first.form);
  const mapped = steer.mappingsOf(first);
  const free = targets.filter(({ id }) => !mapped.some(({ target }) => target.id === id));
  const map = session.sound(first.sound ?? usual.sound)?.map;
  const range = first.range ?? usual.range;
  const [from, to] = [range?.from ?? 0, range?.to ?? 1];
  const passage = useMemo(() => map && new Passage(map, { from, to }), [map, from, to]);
  if (targets.length === 0) return null;
  // An artwork can have a sound of its own, which the playhead knows nothing of.
  const heard = !first.sound || first.sound === usual.sound;
  const [start, end] = [usual.range?.from ?? 0, usual.range?.to ?? 1];
  const now = () => (start + moment() * (end - start) - from) / (to - from);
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
          now={heard ? now : null}
          onRestart={() =>
            edit(`Start over with ${target.name.toLowerCase()}`, (o) =>
              steer.restartMapping(o, target.id),
            )
          }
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
  /** Null when the playhead belongs to another sound. */
  now: (() => number) | null;
  open: boolean;
  onOpen(open: boolean): void;
  onDrop(): void;
  onRestart(): void;
  onChange(part: Partial<Mapping>, gesture?: string): void;
}

function Steered(props: SteeredProps) {
  const { target, mapping, passage, now, open, onOpen, onDrop, onRestart, onChange } = props;
  const id = useId();
  const section = useRef<HTMLElement>(null);
  // One that was just added is below what was in sight, on a phone above all.
  useEffect(() => {
    if (open) section.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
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
    <section ref={section} className="steered" aria-labelledby={id} data-off={off || undefined}>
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
      <Curve {...{ target, mapping, passage, now, open }} />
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
            <summary>
              <CaretRightIcon size={11} weight="bold" />
              Finer control
            </summary>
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
          <Button
            className="hold"
            label="Start over"
            hint="Steers it as when you added it."
            onClick={onRestart}
          />
        </div>
      )}
    </section>
  );
}

const [WIDE, TALL, POINTS] = [240, 60, 240];
const heightOf = (share: number) => (TALL * (1 - share)).toFixed(1);

/** A track of values as a line from the start of the passage to its end. */
const pathOf = (at: (share: number) => number) =>
  Array.from({ length: POINTS }, (_, i) => {
    const share = i / (POINTS - 1);
    return `${i ? 'L' : 'M'}${(share * WIDE).toFixed(1)} ${heightOf(at(share))}`;
  }).join('');

/** What is heard, as a ground, and what becomes of it, as a line. */
function Curve(props: Pick<SteeredProps, 'target' | 'mapping' | 'passage' | 'now' | 'open'>) {
  const { target, mapping, passage, now, open } = props;
  const { input, threshold } = mapping;
  const drawn = useMemo(() => {
    if (!passage) return null;
    const [heard, gives] = [heardBy(mapping, passage), follow(mapping, passage)];
    const at = (share: number) =>
      heard[Math.min(heard.length - 1, Math.floor(share * heard.length))] as number;
    return { at, gives, ground: `${pathOf(at)}V${TALL}H0Z`, line: pathOf(gives) };
  }, [mapping, passage]);
  const sign = useRef<HTMLSpanElement>(null);
  const said = useRef<HTMLParagraphElement>(null);

  // Read at every frame, but written only when the playhead has moved.
  useEffect(() => {
    if (!open || !drawn || !now) return;
    let [frame, last] = [0, Number.NaN];
    const show = () => {
      const share = now();
      if (share !== last) {
        last = share;
        const inside = share >= 0 && share <= 1;
        sign.current?.toggleAttribute('hidden', !inside);
        if (sign.current) sign.current.style.left = `${share * 100}%`;
        if (said.current) {
          said.current.textContent = inside ? sayNow(target, mapping, drawn, share) : '';
        }
      }
      frame = requestAnimationFrame(show);
    };
    show();
    return () => cancelAnimationFrame(frame);
  }, [open, drawn, now, target, mapping]);

  const marks = [...new Set([...input.filter((one) => one > 0 && one < 1), threshold])];
  const end = (value: number) => `${Number(value.toFixed(2))}${target.unit}`;
  return (
    <>
      <div className="steered-graph" data-open={open || undefined} aria-hidden="true">
        <svg viewBox={`0 0 ${WIDE} ${TALL}`} preserveAspectRatio="none">
          <title>{`${FEATURES[mapping.from].name} and ${target.name}`}</title>
          <path className="steered-heard" d={drawn?.ground} />
          {open &&
            marks
              .filter((one) => one > 0)
              .map((one) => (
                <path
                  key={one}
                  className="steered-limit"
                  d={`M0 ${heightOf(one)}H${WIDE}`}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
          <path className="steered-gives" d={drawn?.line} vectorEffect="non-scaling-stroke" />
        </svg>
        {open && (
          <>
            <span className="steered-end">{end(target.max)}</span>
            <span className="steered-end">{end(target.min)}</span>
            <span ref={sign} className="steered-now" />
          </>
        )}
      </div>
      {open && <p ref={said} className="steered-says" />}
    </>
  );
}

/** What is heard at the playhead, and what the setting is there. */
function sayNow(
  target: steer.Target,
  mapping: Mapping,
  { at, gives }: { at(share: number): number; gives(share: number): number },
  share: number,
): string {
  const digits = target.step >= 1 ? 0 : target.step >= 0.1 ? 1 : 2;
  const second = mapping.with ? ` and ${FEATURES[mapping.with.from].name.toLowerCase()}` : '';
  const heard = `${FEATURES[mapping.from].name.toLowerCase()}${second} ${Math.round(at(share) * 100)}%`;
  const value = steer.fromShare(target, gives(share)).toFixed(digits);
  return `At the playhead: ${heard}, ${target.name.toLowerCase()} ${value}${target.unit}`;
}
