import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { DiceFiveIcon } from '@phosphor-icons/react/dist/csr/DiceFive';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { ShuffleIcon } from '@phosphor-icons/react/dist/csr/Shuffle';
import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/csr/SlidersHorizontal';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useContext, useState } from 'react';
import { familyOf } from '../../art/families.ts';
import { FEATURE_IDS, FEATURES } from '../../art/features.ts';
import type { InkMode } from '../../art/inks.ts';
import { reactsTo } from '../../art/reacts.ts';
import { type ParamSpec, settingOf } from '../../art/types.ts';
import { same } from '../../doc/page.ts';
import type { ArtColours, ArtObject, Leaf } from '../../doc/types.ts';
import { adjust } from '../../editor/adjust.ts';
import * as art from '../../editor/artwork.ts';
import { startOf } from '../../editor/make.ts';
import { mappingTo } from '../../editor/mappings.ts';
import { Button, Choice, Fader, Toggle } from '../controls.tsx';
import { FORMS, FormPicker } from '../FormPicker.tsx';
import { GoToPart, Length, Pick, Section } from '../fields.tsx';
import { InkField, StopsField } from '../PaintField.tsx';
import type { Session } from '../session.ts';
import { groupsOf, isSwitch, summaryOf } from '../settingGroups.ts';
import type { PanelProps } from './Position.tsx';
import { Steering } from './Steering.tsx';

interface ArtworkProps extends PanelProps {
  session: Session;
  /** As they are seen. At least one. */
  objects: readonly ArtObject[];
  /** Where the playhead is, as a share of the passage. */
  moment(): number;
}

/** What an artwork draws, from which part of the sound, and in which colours. */
export function Artwork({ session, editor, view, objects, moment }: ArtworkProps) {
  const [first] = objects as readonly [ArtObject, ...ArtObject[]];
  const { family, form, params, reading } = first;
  const goTo = useContext(GoToPart);
  const [steering, setSteering] = useState<string | null>(null);
  const edit = (label: string, change: (object: ArtObject) => ArtObject, gesture?: string) =>
    editor.edit(
      label,
      (now, seen) =>
        adjust(now, seen, view.selection, (leaf: Leaf) =>
          leaf.kind === 'art' ? change(leaf) : leaf,
        ),
      gesture,
    );
  const oneFamily = objects.every((object) => object.family === family);
  const alike = oneFamily && objects.every((object) => object.form === form);
  const { forms, hint } = familyOf(family);
  const start = startOf(family, form);
  const reacts = reactsTo(family, form);
  const varying = art.paramsOf(family, form).filter(({ names }) => !names);
  const empty = view.shown.notices.some(
    ({ id, kind }) => kind === 'empty' && objects.some((object) => object.id === id),
  );
  const raised = alike && reacts.floor && reading.floor > start.reading.floor;
  const changed = !same(params, start.params) || !same(reading, start.reading);
  const setting = (spec: ParamSpec) => {
    const { id, label, hint: says, min, max, step, unit } = spec;
    const value = settingOf(params, spec);
    const steered = mappingTo(first, id);
    if (steered && !steered.off) {
      return (
        <div key={id} className="follows">
          <p>
            <span>{label}</span> follows {FEATURES[steered.from].name.toLowerCase()}
          </p>
          <Button
            bare
            label={`Change what ${label.toLowerCase()} follows`}
            icon={<SlidersHorizontalIcon size={16} />}
            onClick={() => {
              setSteering(id);
              goTo('Sound');
            }}
          />
        </div>
      );
    }
    const set = (next: number, gesture?: string) =>
      edit(`Change ${label.toLowerCase()}`, (o) => art.setParam(o, id, next), gesture);
    if (spec.names) {
      return (
        <Choice<string>
          key={id}
          {...{ label, hint: says }}
          value={String(value)}
          options={spec.names.map((name, i) => ({ id: String(min + i), name }))}
          onChange={(next) => set(Number(next))}
        />
      );
    }
    return isSwitch(spec) ? (
      <Toggle
        key={id}
        {...{ label, hint: says }}
        checked={value === 1}
        onChange={(on) => set(on ? 1 : 0)}
      />
    ) : (
      <Fader
        key={id}
        {...{ label, hint: says, value, min, max, step, unit }}
        rest={start.params[id] ?? min}
        onChange={(next) => set(next, `param ${id}`)}
      />
    );
  };
  return (
    <>
      <Section
        part="Drawing"
        title="Artwork"
        extra={
          alike && (
            <div className="row-icons">
              {reacts.seed && (
                <Button
                  bare
                  label="Draw another version"
                  icon={<ShuffleIcon size={16} />}
                  onClick={() =>
                    edit('Draw another version', (object) => ({
                      ...object,
                      seed: art.nextSeed(object.seed),
                    }))
                  }
                />
              )}
              <Button
                bare
                label="Put every setting back"
                icon={<ArrowCounterClockwiseIcon size={16} />}
                disabled={!changed}
                onClick={() => edit('Reset artwork', art.resetForm)}
              />
            </div>
          )
        }
      >
        <FormPicker
          {...{ session }}
          doc={view.doc}
          like={first}
          // The strip of forms under it says the rest.
          says={alike && forms.length > 1 ? familyOf(family).name : null}
          about={oneFamily ? hint : null}
          value={alike ? (FORMS.find(({ id }) => id === `${family}/${form}`) ?? null) : null}
          onChange={(next) =>
            edit('Change artwork', (object) => art.setFamily(object, next.family, next.form))
          }
        />
        {oneFamily && (
          <>
            {empty && (
              <div className="empty-art">
                <p role="status">
                  This drawing finds nothing to draw here.{' '}
                  {raised
                    ? 'Quiet sound is left out by the threshold.'
                    : 'Try another drawing, or another passage of the sound.'}
                </p>
                {raised && (
                  <Button
                    label="Put the threshold back"
                    onClick={() =>
                      edit('Change threshold', (o) =>
                        art.setReading(o, { floor: start.reading.floor }),
                      )
                    }
                  />
                )}
              </div>
            )}
            {forms.length > 1 && (
              <Choice<string>
                label="Form"
                className="keys keys-wrap"
                value={alike ? form : ''}
                options={forms}
                onChange={(next) => edit('Change form', (object) => art.setForm(object, next))}
              />
            )}
          </>
        )}
      </Section>
      {alike &&
        groupsOf(family, form).map(({ name, specs }) => (
          <Section
            key={`${family} ${name}`}
            id={`${family} ${name}`}
            part="Drawing"
            title={name}
            summary={summaryOf(specs, first)}
            always={
              objects.some((object) => art.movedIn(object, specs).length > 0) && (
                <ResetGroup
                  name={name}
                  labels={specs.map(({ label }) => label)}
                  onReset={() =>
                    edit(`Reset ${name.toLowerCase()}`, (o) => art.resetParams(o, specs))
                  }
                />
              )
            }
          >
            {specs.map(setting)}
          </Section>
        ))}
      {alike && (
        <Section part="Drawing" title="Variation">
          <Button
            className="hold"
            label="Vary the settings"
            hint="Moves every setting of the drawing a little, at random. Undo goes back."
            icon={<DiceFiveIcon size={16} />}
            onClick={() => edit('Vary the settings', art.vary)}
          />
          <details className="steered-more">
            <summary>
              <CaretRightIcon size={11} weight="bold" />
              Keep when varying{first.held?.length ? ` (${first.held.length})` : ''}
            </summary>
            {varying.map(({ id, label }) => (
              <Toggle
                key={id}
                label={label}
                hint={`Keeps ${label.toLowerCase()} as it is when the others move, here and in a series.`}
                checked={first.held?.includes(id) ?? false}
                onChange={(on) =>
                  edit(on ? 'Hold a setting' : 'Let a setting move', (o) => art.setHold(o, id, on))
                }
              />
            ))}
          </details>
        </Section>
      )}
      {alike && reacts.floor && (
        <Section
          part="Sound"
          title="Reading"
          always={
            objects.some((object) => !same(object.reading, start.reading)) && (
              <ResetGroup
                name="Reading"
                labels={[
                  'Threshold',
                  reacts.contrast && 'Contrast',
                  reacts.even && 'Evenness',
                ].filter((label) => label !== false)}
                onReset={() => edit('Reset reading', art.resetReading)}
              />
            )
          }
        >
          <Fader
            label="Threshold"
            hint="Sound quieter than this leaves no mark."
            value={Math.round(reading.floor * 100)}
            rest={Math.round(start.reading.floor * 100)}
            {...{ min: 0, max: 90, step: 1, unit: '%' }}
            onChange={(value) =>
              edit('Change threshold', (o) => art.setReading(o, { floor: value / 100 }), 'floor')
            }
          />
          {reacts.contrast && (
            <Fader
              label="Contrast"
              hint="High values keep only the loudest sound. Low values bring up the quiet detail."
              value={reading.contrast}
              rest={start.reading.contrast}
              {...{ min: 0.2, max: 4, step: 0.1 }}
              onChange={(contrast) =>
                edit('Change contrast', (o) => art.setReading(o, { contrast }), 'contrast')
              }
            />
          )}
          {reacts.even && (
            <Fader
              label="Evenness"
              hint="Lifts quiet stretches towards loud ones, so that a break shows what is played in it."
              value={Math.round((reading.even ?? 0) * 100)}
              rest={Math.round((start.reading.even ?? 0) * 100)}
              {...{ min: 0, max: 100, step: 1, unit: '%' }}
              onChange={(value) =>
                edit('Change evenness', (o) => art.setReading(o, { even: value / 100 }), 'even')
              }
            />
          )}
        </Section>
      )}
      {alike && (
        <Steering
          open={steering}
          onOpen={setSteering}
          {...{ session, objects, moment, edit }}
          usual={{ sound: view.doc.sound?.id, range: view.doc.range }}
        />
      )}
      <Colours {...{ view, objects, edit }} />
    </>
  );
}

/** Puts back what a group holds. */
function ResetGroup({
  name,
  labels,
  onReset,
}: {
  name: string;
  labels: readonly string[];
  onReset(): void;
}) {
  return (
    <button
      type="button"
      className="section-reset"
      aria-label={`Reset ${name}`}
      data-hint={`Puts back ${labels.map((label) => label.toLowerCase()).join(', ')}.`}
      onClick={({ currentTarget }) => {
        onReset();
        // It goes away with nothing left to put back, and hands the focus to its group.
        currentTarget.closest('.section')?.querySelector<HTMLElement>('[aria-expanded]')?.focus();
      }}
    >
      Reset
    </button>
  );
}

const RULES = [
  { options: art.INK_RULES.map(({ id, name }) => ({ id: id as InkMode, name })) },
  {
    name: 'Measured in the sound',
    options: FEATURE_IDS.filter((id) => id !== 'progress').map((id) => ({
      id: id as InkMode,
      name: FEATURES[id].name,
    })),
  },
];

interface ColoursProps extends Omit<ArtworkProps, 'session' | 'editor' | 'moment'> {
  edit(label: string, change: (object: ArtObject) => ArtObject, gesture?: string): void;
}

function Colours({ view, objects, edit }: ColoursProps) {
  const { palette, page } = view.doc;
  const [first] = objects as readonly [ArtObject, ...ArtObject[]];
  const { colours, by } = first;
  const set = (
    label: string,
    change: (colours: ArtColours) => ArtColours,
    gesture?: string,
  ): void => edit(label, (o) => ({ ...o, colours: change(o.colours) }), gesture);
  const ruled = objects.some(({ family, form }) => reactsTo(family, form).ink);
  const rule = art.INK_RULES.find(({ id }) => id === by);
  const says = rule?.hint ?? FEATURES[by as keyof typeof FEATURES].hint;
  return (
    <Section part="Colour" title="Colours">
      <Choice<ArtColours['kind']>
        label="Colours from"
        value={colours.kind}
        options={[
          { id: 'inks', name: 'Inks', hint: 'Separate colours, each for some of the marks.' },
          { id: 'ramp', name: 'Gradient', hint: 'Colours in steps from one end to the other.' },
        ]}
        onChange={(kind) =>
          edit('Change colours', (o) => ({
            ...o,
            colours: art.setColourKind(o.colours, kind, palette),
            // A gradient in one colour is none.
            ...(kind === 'ramp' && o.by === 'one' && { by: 'pitch' as const }),
          }))
        }
      />
      {ruled ? (
        <Pick<InkMode>
          label="Follow"
          hint={`What decides the colour of a mark. ${says}`}
          value={objects.every((object) => object.by === by) ? by : null}
          groups={RULES}
          onChange={(next) => edit('Change what colours follow', (o) => ({ ...o, by: next }))}
        />
      ) : (
        <Toggle
          label="One colour"
          hint="Otherwise the marks of this form take the colours in turn."
          checked={by === 'one'}
          onChange={(on) => edit('Change colours', (o) => ({ ...o, by: on ? 'one' : 'pitch' }))}
        />
      )}
      {colours.kind === 'inks' ? (
        <>
          {colours.colours.slice(0, by === 'one' ? 1 : undefined).map((colour, i, shown) => (
            <InkField
              // biome-ignore lint/suspicious/noArrayIndexKey: a colour is its place in the row
              key={i}
              plain
              label={`Colour ${i + 1}`}
              hint="Printed on the marks that fall to this colour."
              value={colour}
              palette={palette}
              onChange={(next, held) =>
                set(
                  'Change colour',
                  (o) => art.setColour(o, i, next),
                  held ? `colour ${i}` : undefined,
                )
              }
              extra={
                shown.length > 1 && (
                  <Button
                    bare
                    label={`Remove colour ${i + 1}`}
                    icon={<XIcon size={13} />}
                    onClick={() => set('Remove colour', (o) => art.dropColour(o, i))}
                  />
                )
              }
            />
          ))}
          {by !== 'one' && colours.colours.length < art.MOST_COLOURS && (
            <Button
              className="hold"
              label="Add a colour"
              icon={<PlusIcon size={14} />}
              onClick={() => set('Add colour', (o) => art.addColour(o, palette))}
            />
          )}
        </>
      ) : (
        <>
          <StopsField
            stops={colours.stops}
            palette={palette}
            onChange={(stops, held) =>
              set(
                'Change gradient',
                (o) => (o.kind === 'ramp' ? { ...o, stops } : o),
                held ? 'ramp' : undefined,
              )
            }
          />
          <Fader
            label="Steps"
            hint="How many flat colours the gradient is cut into."
            value={colours.steps}
            rest={8}
            {...{ min: 2, max: art.MOST_COLOURS, step: 1 }}
            onChange={(steps) =>
              set('Change steps', (o) => (o.kind === 'ramp' ? { ...o, steps } : o), 'steps')
            }
          />
        </>
      )}
      <Toggle
        label="Overprint"
        hint="Inks mix where they overlap, as they do on a press."
        checked={first.overprint}
        onChange={(overprint) => edit('Change overprint', (o) => ({ ...o, overprint }))}
      />
      <div className="nums">
        <Length
          label="Misprint"
          hint="Each colour after the first is printed this far off, as on a badly set press."
          page={page.unit}
          value={first.slip ?? 0}
          min={-Math.max(page.width, page.height) / 10}
          max={Math.max(page.width, page.height) / 10}
          onCommit={(slip) =>
            edit('Change misprint', ({ slip: _, ...o }) => (slip === 0 ? o : { ...o, slip }))
          }
        />
      </div>
    </Section>
  );
}
