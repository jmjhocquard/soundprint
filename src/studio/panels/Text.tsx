import { TextAaIcon } from '@phosphor-icons/react/dist/csr/TextAa';
import { TextAlignCenterIcon } from '@phosphor-icons/react/dist/csr/TextAlignCenter';
import { TextAlignJustifyIcon } from '@phosphor-icons/react/dist/csr/TextAlignJustify';
import { TextAlignLeftIcon } from '@phosphor-icons/react/dist/csr/TextAlignLeft';
import { TextAlignRightIcon } from '@phosphor-icons/react/dist/csr/TextAlignRight';
import { type ReactNode, useId, useState } from 'react';
import { FIGURES } from '../../doc/fields.ts';
import { LIMITS } from '../../doc/read.ts';
import {
  type Align,
  type Curve,
  DETAIL_FIELDS,
  type Leaf,
  type Sizing,
  type TextCase,
  type TextObject,
} from '../../doc/types.ts';
import { adjust } from '../../editor/adjust.ts';
import { LINES, type Line, lineOf, setLine } from '../../editor/lines.ts';
import * as type from '../../editor/type.ts';
import { type Shows, setShows, showsOf, wordsOf, write } from '../../editor/words.ts';
import { isLocal } from '../../fonts/local.ts';
import type { TextBlock } from '../../text/layout.ts';
import { runsOn } from '../../text/shape.ts';
import { Button, Choice, Fader, Toggle } from '../controls.tsx';
import { FontBrowser } from '../FontBrowser.tsx';
import { FontPicker } from '../FontPicker.tsx';
import { Length, Num, Pick, Section } from '../fields.tsx';
import { PaintField } from '../PaintField.tsx';
import type { Session } from '../session.ts';
import { shared } from '../shared.ts';
import { Unprinted } from '../Unprinted.tsx';
import { noteUsed } from '../useTaste.ts';
import type { PanelProps } from './Position.tsx';

interface TextProps extends PanelProps {
  session: Session;
  /** As they are seen. At least one. */
  objects: readonly TextObject[];
}

/** Changes every selected text. `block` is how the text was set before the change. */
type Edit = (
  label: string,
  change: (object: TextObject, block: TextBlock | undefined) => TextObject,
  gesture?: string,
) => void;

type Part = TextProps & { edit: Edit };

const POINT = 25.4 / 72;
const PIXEL = 25.4 / 96;

/** The words of a text and how they are set. */
export function TextPanel(props: TextProps) {
  const { editor, view, objects } = props;
  const edit: Edit = (label, change, gesture) =>
    editor.edit(
      label,
      (now, seen) =>
        adjust(now, seen, view.selection, (leaf: Leaf) =>
          leaf.kind === 'text' ? change(leaf, seen.blocks.get(leaf.id)) : leaf,
        ),
      gesture,
    );
  const part = { ...props, edit };
  return (
    <>
      {objects.length === 1 && <Content {...props} />}
      <Type {...part} />
      <Colour {...part} />
      <Frame {...part} />
      <Features {...part} />
    </>
  );
}

const SHOWS: readonly { name?: string; options: readonly { id: Shows; name: string }[] }[] = [
  { options: [{ id: 'own', name: 'Its own words' }] },
  { name: 'Details of the track', options: DETAIL_FIELDS },
  {
    name: 'Measured in the sound',
    options: FIGURES.map(({ id, label }) => ({ id, name: label })),
  },
];

function Content({ editor, view, objects }: TextProps) {
  const label = useId();
  const [{ id }] = objects as readonly [TextObject];
  const words = wordsOf(view.doc, id);
  if (!words) return null;
  const { value, field } = words;
  const shows = field ?? showsOf(value);
  const figure = FIGURES.some((item) => item.id === shows);
  const name = DETAIL_FIELDS.find((detail) => detail.id === field)?.name;
  return (
    <Section part="Type" title="Words">
      <Pick<Shows>
        label="Shows"
        hint="A detail of the track is the same wherever it is shown. A figure follows the sound."
        value={shows}
        groups={SHOWS}
        onChange={(next) =>
          editor.edit('Change what a text shows', (now, seen) => setShows(now, seen, id, next))
        }
      />
      {!figure && (
        <div className="words-field">
          <label className="unseen" htmlFor={label}>
            {name ?? 'Words'}
          </label>
          <textarea
            id={label}
            rows={Math.min(8, Math.max(2, value.split('\n').length))}
            maxLength={field ? LIMITS.line : LIMITS.text}
            value={value}
            placeholder={name && `No ${name.toLowerCase()} yet`}
            spellCheck={false}
            onChange={({ target }) =>
              editor.edit('Edit words', (now) => write(now, id, target.value), `words ${id}`)
            }
          />
        </div>
      )}
      <Unprinted view={view} id={id} />
    </Section>
  );
}

const ALIGN_ICONS: Record<Align, ReactNode> = {
  start: <TextAlignLeftIcon size={17} />,
  centre: <TextAlignCenterIcon size={17} />,
  end: <TextAlignRightIcon size={17} />,
  justify: <TextAlignJustifyIcon size={17} />,
};

const CASES: readonly { id: TextCase; name: string; face: ReactNode; hint: string }[] = [
  { id: 'typed', name: 'As typed', face: 'As is', hint: 'Capitals as they were typed.' },
  { id: 'upper', name: 'Capitals', face: 'AA', hint: 'Everything in capitals.' },
  { id: 'lower', name: 'Small letters', face: 'aa', hint: 'Nothing in capitals.' },
  { id: 'title', name: 'Title case', face: 'Aa', hint: 'A capital for each word.' },
];

function Type({ session, editor, view, objects, edit }: Part) {
  const [first] = objects as readonly [TextObject, ...TextObject[]];
  const { style } = first;
  const { unit } = view.doc.page;
  const font = shared(objects, (object) => object.style.font);
  const family = session.family(font);
  const size = shared(objects, ({ id, sizing, style: own }) =>
    sizing.mode === 'fit' ? (view.shown.blocks.get(id)?.size ?? own.size) : own.size,
  );
  const [measure, name] = unit === 'px' ? [PIXEL, 'px'] : [POINT, 'pt'];
  const state = objects
    .map((object) => session.library.state(object.style))
    .find((each) => each === 'failed' || each === 'unknown');
  const [browsing, setBrowsing] = useState(false);
  const cuts = family ? type.cutsOf(family) : [];
  const cut = type.cutOf(cuts, style);
  const align = shared(objects, (object) => object.style.align);
  const leading = shared(objects, (object) => object.style.leading);
  return (
    <Section part="Type" title="Type">
      <FontPicker
        value={family}
        other={font === null ? 'Mixed' : font.replace(/^local:/, '')}
        own={session.ownFonts}
        onChange={(next) => {
          noteUsed(next.id);
          edit('Change font', (object) => type.setFont(object, next));
        }}
      />
      <Button
        className="hold"
        label="Browse all fonts"
        icon={<TextAaIcon size={16} />}
        onClick={() => setBrowsing(true)}
      />
      <FontBrowser
        {...{ session }}
        open={browsing}
        onOpen={setBrowsing}
        like={first}
        onUse={(next, cut) => {
          noteUsed(next.id);
          edit('Change font', (object) => type.setStyle(type.setFont(object, next), cut));
        }}
        onPair={(pairing) => {
          const [title, text] = [session.family(pairing.title), session.family(pairing.text)];
          if (!title || !text) return;
          for (const { id } of [text, title]) noteUsed(id);
          editor.edit('Pair fonts', (now, seen) => type.setPair(now, seen, title, text));
        }}
      />
      {state === 'failed' && (
        <p className="caution">
          {family?.name} could not be loaded, so another font stands in for it.{' '}
          <button type="button" className="text-button" onClick={() => session.retry()}>
            Try again
          </button>
        </p>
      )}
      {state === 'unknown' && (
        <p className="caution">
          {font && isLocal(font)
            ? 'This font came from a file. Add the file again under “Browse all fonts”. Until then another font stands in for it.'
            : 'This font is not in the library, so another stands in for it.'}
        </p>
      )}
      {cuts.length > 1 && (
        <Pick
          label="Style"
          value={cut?.id ?? null}
          other="Own setting"
          groups={[{ options: cuts }]}
          onChange={(id) => {
            const next = cuts.find((item) => item.id === id);
            if (next) edit('Change style', (object) => type.setCut(object, next));
          }}
        />
      )}
      {family &&
        type.axesFor(family, style).map((axis) => {
          const { tag, name: label, min, max } = axis;
          return (
            <Fader
              key={tag}
              label={label}
              hint={`This font can be drawn at every setting from ${min} to ${max}.`}
              value={type.axisValue(style, axis)}
              rest={axis.default}
              {...{ min, max, step: max - min > 20 ? 1 : max - min > 2 ? 0.1 : 0.01 }}
              onChange={(value) =>
                edit(
                  `Change ${label.toLowerCase()}`,
                  (object) => type.setAxis(object, tag, value),
                  `axis ${tag}`,
                )
              }
            />
          );
        })}
      <div className="nums">
        <Num
          label="Size"
          unit={name}
          {...{ digits: 1, min: 0.1, max: 20_000 }}
          value={size === null ? null : Math.round((size / measure) * 100) / 100}
          onCommit={(next) => edit('Change size', (object) => type.setSize(object, next * measure))}
        />
        <Num
          label="Line distance"
          hint="From one line to the next, as a share of the type size."
          unit="%"
          {...{ digits: 0, min: 0, max: 1000 }}
          value={leading === null ? null : Math.round(leading * 100)}
          onCommit={(next) =>
            edit('Change line distance', (object) => type.setStyle(object, { leading: next / 100 }))
          }
        />
      </div>
      <Fader
        label="Tracking"
        hint="Space between letters, in thousandths of the type size."
        value={Math.round(style.tracking * 1000)}
        rest={0}
        {...{ min: -200, max: 1000, step: 5 }}
        onChange={(next) =>
          edit(
            'Change tracking',
            (object) => type.setStyle(object, { tracking: next / 1000 }),
            'tracking',
          )
        }
      />
      <Choice<Align>
        label="Alignment"
        value={align ?? ('' as Align)}
        options={type.ALIGNS.map(({ id, name: says }) => ({
          ...{ id, name: says, face: ALIGN_ICONS[id] },
        }))}
        onChange={(next) => edit('Align text', (object) => type.setStyle(object, { align: next }))}
      />
      <Choice<TextCase>
        label="Capitals"
        value={shared(objects, (object) => object.style.case) ?? ('' as TextCase)}
        options={CASES}
        onChange={(next) =>
          edit('Change capitals', (object) => type.setStyle(object, { case: next }))
        }
      />
    </Section>
  );
}

function Colour({ view, objects, edit }: Part) {
  const { palette, page } = view.doc;
  const [first] = objects as readonly [TextObject, ...TextObject[]];
  const usual = Math.min(page.width, page.height) * 0.002;
  const { lines = [] } = view.shown.blocks.get(first.id) ?? {};
  // What is printed, because a field such as the title can hold any script.
  const printed = lines.map(({ text }) => text).join(' ');
  return (
    <Section part="Colour" title="Fill and outline">
      <PaintField
        label="Fill"
        hint="The colour of the letters."
        value={shared(objects, ({ fill }) => fill)}
        palette={palette}
        onChange={(fill, held) =>
          edit('Change fill', (object) => ({ ...object, fill }), held ? 'fill' : undefined)
        }
      />
      <PaintField
        label="Outline"
        hint="A line along the edge of the letters."
        value={shared(objects, ({ stroke }) => stroke)}
        palette={palette}
        onChange={(stroke, held) =>
          edit(
            'Change outline',
            (object) => ({
              ...object,
              stroke,
              // A line without a width would look as if nothing had happened.
              strokeWidth: object.strokeWidth || usual,
            }),
            held ? 'stroke' : undefined,
          )
        }
      />
      {first.stroke !== 'none' && (
        <div className="nums">
          <Length
            label="Outline width"
            page={page.unit}
            min={0}
            max={Math.min(page.width, page.height)}
            value={shared(objects, ({ strokeWidth }) => strokeWidth)}
            onCommit={(strokeWidth) =>
              edit('Change outline', (object) => ({ ...object, strokeWidth }))
            }
          />
        </div>
      )}
      {first.stroke !== 'none' && (
        <Toggle
          label="Join letters"
          hint="Letters that touch share one outline. For scripts, and for words set very tight."
          checked={first.joined ?? runsOn(printed)}
          onChange={(joined) => edit('Join letters', (object) => ({ ...object, joined }))}
        />
      )}
    </Section>
  );
}

const MODES: readonly { id: Sizing['mode']; name: string; hint: string }[] = [
  { id: 'natural', name: 'Free', hint: 'Lines break only where you break them.' },
  { id: 'width', name: 'Column', hint: 'Lines break at the width of the box.' },
  { id: 'box', name: 'Box', hint: 'Lines break in a box of fixed width and height.' },
  { id: 'fit', name: 'Fit', hint: 'The type is as large as the box allows.' },
];
type Down = Extract<Sizing, { mode: 'box' }>['down'];
const DOWN: readonly { id: Down; name: string }[] = [
  { id: 'start', name: 'Top' },
  { id: 'centre', name: 'Middle' },
  { id: 'end', name: 'Bottom' },
];
type Bend = Curve['kind'] | 'straight';
const BENDS: readonly { id: Bend; name: string; hint: string }[] = [
  { id: 'straight', name: 'Straight', hint: 'Lines run straight.' },
  { id: 'arc', name: 'Arc', hint: 'The line bends up or down.' },
  { id: 'circle', name: 'Circle', hint: 'The line runs around the box.' },
  { id: 'path', name: 'Path', hint: 'The words run along a wave, a spiral or a shape of yours.' },
];

function Frame({ view, objects, edit }: Part) {
  const [first] = objects as readonly [TextObject, ...TextObject[]];
  const { sizing, curve, style } = first;
  const mode = shared(objects, (object) => object.sizing.mode);
  const resize = (next: Sizing, gesture?: string) =>
    edit(
      'Change text box',
      (object) => (object.sizing.mode === next.mode ? { ...object, sizing: next } : object),
      gesture,
    );
  const several = objects.some(({ text }) => text.includes('\n'));
  const overflows = objects.some(({ id }) => view.shown.blocks.get(id)?.overflows);
  return (
    <Section part="Place" title="Text box">
      {!curve && (
        <Choice<Sizing['mode']>
          label="Text box"
          value={mode ?? ('' as Sizing['mode'])}
          options={MODES}
          onChange={(next) =>
            edit('Change text box', (object, block) => type.setSizing(object, next, block))
          }
        />
      )}
      {!curve && mode === 'width' && sizing.mode === 'width' && (
        <Toggle
          label="Even lines"
          hint="Breaks the lines so that all of them are about as long."
          checked={sizing.even ?? false}
          onChange={(even) => {
            const { even: _, ...rest } = sizing;
            resize(even ? { ...rest, even } : rest);
          }}
        />
      )}
      {!curve && mode === 'box' && sizing.mode === 'box' && (
        <>
          <Choice<Down>
            label="Place in the box"
            value={sizing.down}
            options={DOWN}
            onChange={(down) => resize({ ...sizing, down })}
          />
          <Toggle
            label="Hide what does not fit"
            hint="Leaves out the lines that reach below the box."
            checked={sizing.overflow === 'cut'}
            onChange={(cut) => resize({ ...sizing, overflow: cut ? 'cut' : 'show' })}
          />
        </>
      )}
      {!curve && mode === 'fit' && sizing.mode === 'fit' && (
        <>
          <div className="nums">
            <Num
              label="Most lines"
              hint="The words are spread over as many lines as make them largest, up to this."
              {...{ digits: 0, min: 1, max: 20 }}
              value={sizing.lines}
              onCommit={(lines) => {
                const { exact: _, ...rest } = sizing;
                resize({ ...rest, lines: Math.round(lines) });
              }}
            />
          </div>
          <Toggle
            label="Equal line spacing"
            hint="Otherwise each line stands as close to the last as its letters allow."
            checked={sizing.even ?? false}
            onChange={(even) => {
              const { even: _, ...rest } = sizing;
              resize(even ? { ...rest, even } : rest);
            }}
          />
        </>
      )}
      {!curve && overflows && (
        <p className="caution">
          {sizing.mode === 'box' && sizing.overflow === 'cut'
            ? 'Some lines do not fit and are left out.'
            : 'The words reach outside their box.'}
        </p>
      )}
      <Choice<Bend>
        label="Line"
        value={curve?.kind ?? 'straight'}
        options={BENDS}
        onChange={(next) =>
          edit('Bend text', (object, block) => {
            const { page } = view.doc;
            if (next === object.curve?.kind) return object;
            if (next === 'path') return setLine(object, LINES[0] as Line, block, page);
            return type.setCurve(object, next === 'straight' ? null : next, block, page);
          })
        }
      />
      {curve?.kind === 'arc' && (
        <Fader
          label="Bend"
          hint="Above zero the middle rises. Below zero it sinks."
          value={curve.bend}
          rest={0}
          {...{ min: -100, max: 100, step: 1 }}
          onChange={(bend) =>
            edit('Bend text', (object) => ({ ...object, curve: { kind: 'arc', bend } }), 'bend')
          }
        />
      )}
      {curve?.kind === 'circle' && (
        <Fader
          label="Middle at"
          hint="Where on the circle the middle of the words is. 0 is the top."
          value={((((Math.round(curve.at) + 180) % 360) + 360) % 360) - 180}
          rest={0}
          {...{ min: -180, max: 180, step: 1, unit: '°' }}
          onChange={(at) =>
            edit('Bend text', (object) => ({ ...object, curve: { ...curve, at } }), 'around')
          }
        />
      )}
      {curve?.kind === 'path' && (
        <>
          <Pick<string>
            label="Path"
            hint="To use a line of your own, select a text and a shape together, then “Put the text on the shape”."
            value={lineOf(curve.path)?.id ?? 'own'}
            groups={[
              {
                options: [
                  ...LINES.map(({ id, name }) => ({ id, name })),
                  ...(lineOf(curve.path) ? [] : [{ id: 'own', name: 'From a shape' }]),
                ],
              },
            ]}
            onChange={(id) => {
              const line = LINES.find((one) => one.id === id);
              if (!line) return;
              edit('Bend text', (object, block) => setLine(object, line, block, view.doc.page));
            }}
          />
          <Fader
            label="Middle at"
            hint="Where on the path the middle of the words is, from its start to its end."
            value={Math.round(curve.at * 1000) / 10}
            rest={50}
            {...{ min: 0, max: 100, step: 0.5, unit: '%' }}
            onChange={(at) =>
              edit(
                'Bend text',
                (object) => ({ ...object, curve: { ...curve, at: at / 100 } }),
                'around',
              )
            }
          />
        </>
      )}
      {(curve?.kind === 'circle' || curve?.kind === 'path') && (
        <>
          <Fader
            label="Distance"
            hint="How far from the line the words stand, as a share of the type size."
            value={Math.round((curve.lift ?? 0) * 100)}
            rest={0}
            {...{ min: -200, max: 200, step: 1, unit: '%' }}
            onChange={(lift) =>
              edit(
                'Bend text',
                (object) => ({ ...object, curve: { ...curve, lift: lift / 100 } }),
                'lift',
              )
            }
          />
          <Toggle
            label={curve.kind === 'circle' ? 'Inside the circle' : 'Other side'}
            hint={
              curve.kind === 'circle'
                ? 'The words stand on the inner side of the line.'
                : 'The words stand below the line and run the other way.'
            }
            checked={curve.inside}
            onChange={(inside) =>
              edit('Bend text', (object) => ({ ...object, curve: { ...curve, inside } }))
            }
          />
        </>
      )}
      {several && (
        <Fader
          label="Paragraphs"
          hint="Extra space between paragraphs, as a share of the type size."
          value={Math.round(style.paragraph * 100)}
          rest={0}
          {...{ min: 0, max: 300, step: 5, unit: '%' }}
          onChange={(next) =>
            edit(
              'Space paragraphs',
              (object) => type.setStyle(object, { paragraph: next / 100 }),
              'paragraph',
            )
          }
        />
      )}
    </Section>
  );
}

function Features({ session, objects, edit }: Part) {
  const [first] = objects as readonly [TextObject, ...TextObject[]];
  const font = shared(objects, (object) => object.style.font);
  const family = session.family(font);
  if (!family) return null;
  return (
    <Section part="Type" title="Font features" open={false}>
      {type.featuresOf(family, first.style).map(({ tag, name, on }) => (
        <Toggle
          key={tag}
          label={name}
          hint={`Built into this font as “${tag}”. It shows only where the words have such letters.`}
          checked={on}
          onChange={(next) =>
            edit('Change font features', (object) => type.setFeature(object, tag, next))
          }
        />
      ))}
    </Section>
  );
}
