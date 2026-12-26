import { Popover } from '@base-ui/react/popover';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { type ReactNode, useRef, useState } from 'react';
import { EASINGS, type EasingId, MOTIONS, type MotionId } from '../../art/moment.ts';
import { formatDuration } from '../../doc/figures.ts';
import { FORMAT_GROUPS, UNITS } from '../../doc/formats.ts';
import { DIRECTIONS } from '../../doc/motion.ts';
import type { Strategy } from '../../doc/page.ts';
import { LIMITS } from '../../doc/read.ts';
import {
  DETAIL_FIELDS,
  type Direction,
  type Doc,
  type LengthUnit,
  type Motion,
} from '../../doc/types.ts';
import { clearWords, faintWords } from '../../editor/faint.ts';
import { FINISHES, finishOf, setFinish } from '../../editor/finish.ts';
import { addGuide, dropGuide, guidesOf, moveGuide } from '../../editor/guides.ts';
import { motionOf, setMotion } from '../../editor/motion.ts';
import * as pages from '../../editor/page.ts';
import { makeMain, setPalette, type Tones, toned } from '../../editor/palettes.ts';
import { type Problem, problemsOf, tidy } from '../../editor/tidy.ts';
import { find } from '../../editor/tree.ts';
import { setDetail } from '../../editor/words.ts';
import { leavesOf } from '../../scene/evaluate.ts';
import { HexField } from '../ColourField.tsx';
import { Button, Choice, Fader, TextField, Toggle } from '../controls.tsx';
import { Length, Num, Pick, Section } from '../fields.tsx';
import { LayoutPicker } from '../LayoutPicker.tsx';
import { Mixer } from '../Mixer.tsx';
import { PalettePicker } from '../PalettePicker.tsx';
import { PopupTop } from '../PopupTop.tsx';
import { plainOn } from '../plates.ts';
import type { Session } from '../session.ts';
import { Unprinted } from '../Unprinted.tsx';
import { useInPlace } from '../useBeside.ts';
import type { PanelProps } from './Position.tsx';

const STRATEGIES: readonly { id: Strategy; name: string; hint: string }[] = [
  {
    id: 'reflow',
    name: 'Lay out',
    hint: 'The layout arranges its objects for the new sheet. What you placed by hand keeps its place in proportion.',
  },
  {
    id: 'pin',
    name: 'Keep edges',
    hint: 'Everything keeps its distance to the nearest edge or to the middle.',
  },
  {
    id: 'scale',
    name: 'Scale',
    hint: 'Everything keeps its place in proportion, and grows or shrinks with the sheet.',
  },
];

interface SheetProps extends PanelProps {
  session: Session;
  strategy: Strategy;
  onStrategy(strategy: Strategy): void;
  /** Where the sound is, 0 to 1 through the passage. */
  moment(): number;
  /** Opens what saves the sheet in motion. */
  onFilm(): void;
}

/** The settings of the sheet itself, shown when nothing on it is selected. */
export function SheetPanel(props: SheetProps) {
  return (
    <>
      <Size {...props} />
      <Layout {...props} />
      <Colours {...props} />
      <Finish {...props} />
      <MotionPart {...props} />
      <Details {...props} />
      <GridPart {...props} />
      <Printing {...props} />
    </>
  );
}

function Size({ editor, view, strategy }: SheetProps) {
  const { doc, shown } = view;
  const { page } = doc;
  const wide = pages.isWide(doc);
  const square = page.width === page.height;
  const { least, most } = LIMITS.page;
  const side = { page: page.unit, min: least, max: most };
  const off = shown.notices.filter(({ kind }) => kind === 'outside').map(({ id }) => id);
  const custom = { id: 'custom', name: 'Custom size' };
  return (
    <Section part="Sheet" title="Size">
      <Pick
        label="Format"
        value={page.format}
        groups={[
          ...FORMAT_GROUPS.map(({ name, formats }) => ({
            name,
            options: formats.map((format) => ({ id: format.id, name: format.name })),
          })),
          ...(page.format === 'custom' ? [{ name: 'Other', options: [custom] }] : []),
        ]}
        onChange={(id) =>
          editor.edit('Change format', (now, seen) => pages.setFormat(now, seen, id, strategy))
        }
      />
      <Choice<'upright' | 'wide'>
        label="Orientation"
        value={wide ? 'wide' : 'upright'}
        options={
          square
            ? [{ id: 'upright', name: 'Square', hint: 'A square sheet has only one way round.' }]
            : [
                { id: 'upright', name: 'Portrait' },
                { id: 'wide', name: 'Landscape' },
              ]
        }
        onChange={(next) => {
          if ((next === 'wide') === wide) return;
          editor.edit('Turn the sheet', (now, seen) => pages.turnPage(now, seen, strategy));
        }}
      />
      <div className="nums">
        {(['width', 'height'] as const).map((what) => (
          <Length
            key={what}
            {...side}
            sign={what === 'width' ? 'W' : 'H'}
            label={what === 'width' ? 'Sheet width' : 'Sheet height'}
            value={page[what]}
            onCommit={(value) =>
              editor.edit('Change size', (now, seen) =>
                pages.setSize(now, seen, { [what]: value }, strategy),
              )
            }
          />
        ))}
      </div>
      {off.length > 0 && (
        <p className="caution">
          {off.length === 1 ? 'One object lies' : `${off.length} objects lie`} off the sheet.{' '}
          <button
            type="button"
            className="text-button"
            onClick={() => editor.select(off.filter((id) => find(doc, id)))}
          >
            Select
          </button>
        </p>
      )}
    </Section>
  );
}

/** What a printer asks about, and what becomes of the objects on a sheet of another size. */
function Printing({ editor, view, strategy, onStrategy }: SheetProps) {
  const { page } = view.doc;
  const longest = Math.min(page.width, page.height) / 2;
  const change = (label: string, part: Partial<Doc['page']>) =>
    editor.edit(label, (now) => pages.setPage(now, part));
  const says = [
    page.bleed > 0 && 'bleed',
    page.safe > 0 && 'safe area',
    UNITS[page.unit].name.toLowerCase(),
  ];
  return (
    <Section
      part="Sheet"
      title="Print and resizing"
      open={false}
      summary={says.filter(Boolean).join(', ')}
    >
      <Pick<LengthUnit>
        label="Unit"
        hint="What lengths are shown in. A pixel is a 96th of an inch."
        value={page.unit}
        groups={[
          {
            options: Object.entries(UNITS).map(([id, { name }]) => ({
              id: id as LengthUnit,
              name,
            })),
          },
        ]}
        onChange={(unit) => change('Change unit', { unit })}
      />
      <p className="field-label" aria-hidden="true">
        When the size changes
      </p>
      <Choice<Strategy>
        label="When the size changes"
        value={strategy}
        options={STRATEGIES}
        onChange={onStrategy}
      />
      <div className="nums">
        <Length
          page={page.unit}
          label="Bleed"
          hint="Picture outside the edge, which the printer cuts off. Usually 3 mm."
          {...{ min: 0, max: longest }}
          value={page.bleed}
          onCommit={(bleed) => change('Change bleed', { bleed })}
        />
        <Length
          page={page.unit}
          label="Safe area"
          hint="A line inside the edge. Nothing important should be outside it. It is never printed."
          {...{ min: 0, max: longest * 0.8 }}
          value={page.safe}
          onCommit={(safe) => change('Change safe area', { safe })}
        />
      </div>
    </Section>
  );
}

function sayProblems(problems: readonly Problem[], safe: boolean): string {
  const where = safe ? 'outside the safe area' : 'off the sheet';
  const over = problems.filter(({ kind }) => kind === 'over').length;
  const edge = problems.length - over;
  const said = [
    over > 0 && (over === 1 ? 'Two texts overlap.' : `Texts overlap in ${over} places.`),
    edge > 0 && (edge === 1 ? `A text runs ${where}.` : `${edge} texts run ${where}.`),
  ];
  return `${said.filter(Boolean).join(' ')} Leave it if you mean it.`;
}

function Layout({ session, editor, view }: SheetProps) {
  const { doc, shown } = view;
  const { layout } = doc;
  const loose = leavesOf(doc.objects).filter(({ role, auto }) => role && !auto).length;
  const problems = problemsOf(doc, shown);
  const wrong = [...new Set(problems.flatMap(({ ids }) => ids))];
  return (
    <Section part="Sheet" title="Layout">
      <LayoutPicker {...{ session, editor, doc }} />
      <Length
        across
        page={doc.page.unit}
        label="Margin"
        hint="Free space inside the edge. Layouts keep to it."
        {...{ min: 0, max: Math.min(doc.page.width, doc.page.height) * 0.4 }}
        value={doc.page.margin}
        onCommit={(margin) => editor.edit('Change margin', (now) => pages.setPage(now, { margin }))}
      />
      {layout && (
        <>
          <Fader
            label="Title size"
            hint="As a share of the largest that fits."
            value={Math.round(layout.title * 100)}
            rest={100}
            {...{ min: 5, max: 100, step: 1, unit: '%' }}
            onChange={(value) =>
              editor.edit(
                'Size the title',
                (now) => pages.tuneLayout(now, { title: value / 100 }),
                'title',
              )
            }
          />
          <Fader
            label="Small type"
            hint="Size of the lines around the title, in thousandths of the short side."
            value={Math.round(layout.caption * 10_000) / 10}
            rest={16.5}
            {...{ min: 6, max: 50, step: 0.5 }}
            onChange={(value) =>
              editor.edit(
                'Size the small type',
                (now) => pages.tuneLayout(now, { caption: value / 1000 }),
                'caption',
              )
            }
          />
          <Fader
            label="Artist"
            hint="Size of the artist, in sizes of the small type. Smaller where a long name needs it."
            value={Math.round((layout.artist ?? 1) * 100)}
            rest={100}
            {...{ min: 100, max: 400, step: 5, unit: '%' }}
            onChange={(value) =>
              editor.edit(
                'Size the artist',
                (now) => pages.tuneLayout(now, { artist: value / 100 }),
                'artist',
              )
            }
          />
          {loose > 0 && (
            <Button
              className="hold"
              label={`Take back ${loose === 1 ? 'one object' : `${loose} objects`} placed by hand`}
              onClick={() => editor.edit('Lay out again', pages.layAll)}
            />
          )}
        </>
      )}
      {problems.length > 0 && (
        <div className="advice">
          <p>{sayProblems(problems, doc.page.safe > 0)}</p>
          <div className="pair">
            <Button label="Show" hint="Selects them." onClick={() => editor.select(wrong)} />
            <Button
              label="Make room"
              hint="Moves the words apart and back onto the sheet, as little as will do."
              onClick={() => editor.edit('Make room', tidy)}
            />
          </div>
        </div>
      )}
    </Section>
  );
}

function Colours({ session, editor, view }: PanelProps & { session: Session }) {
  const { palette } = view.doc;
  const { inks, paper } = palette;
  const faint = faintWords(view.doc, view.shown);
  return (
    <Section lone part="Colour" title="Colours">
      <PalettePicker
        palette={palette}
        sound={session.sound(view.doc.sound?.id)}
        onChange={(next, held) =>
          editor.edit(
            'Change palette',
            (now) => setPalette(now, next),
            held ? 'palette' : undefined,
          )
        }
      />
      <div className="inks">
        <PaletteColour
          label="Paper"
          hint="The colour of the sheet."
          value={paper}
          onChange={(hex, held) =>
            editor.edit(
              'Change paper',
              (now) => pages.setPaper(now, hex),
              held ? 'paper' : undefined,
            )
          }
        />
        {inks.map((ink, i) => (
          <PaletteColour
            // biome-ignore lint/suspicious/noArrayIndexKey: an ink is its place in the palette
            key={i}
            label={i === 0 ? 'Main ink' : `Ink ${i + 1}`}
            hint="Everything printed in this ink changes with it."
            value={ink}
            paper={paper}
            onChange={(hex, held) =>
              editor.edit(
                'Change ink',
                (now) => pages.setInk(now, i, hex),
                held ? `ink ${i}` : undefined,
              )
            }
            onMain={i > 0 && (() => editor.edit('Change main ink', (now) => makeMain(now, i)))}
            extra={
              inks.length > 1 && (
                <Button
                  bare
                  label={`Remove ink ${i + 1}`}
                  icon={<XIcon size={13} />}
                  onClick={() => editor.edit('Remove ink', (now) => pages.dropInk(now, i))}
                />
              )
            }
          />
        ))}
      </div>
      <div className="deeds">
        {inks.length < pages.MOST_INKS && (
          <Button
            className="hold"
            label="Add an ink"
            icon={<PlusIcon size={14} />}
            onClick={() => editor.edit('Add ink', pages.addInk)}
          />
        )}
        <Button
          className="outlined"
          label="Swap paper and ink"
          hint="The paper takes the colour of the main ink, and the main ink that of the paper."
          onClick={() => editor.edit('Swap colours', pages.invert)}
        />
        <Button
          className="outlined"
          label="Move the inks on"
          hint="Each ink takes the place of the next one, and the last becomes the main ink."
          onClick={() => editor.edit('Move the inks on', pages.rotateInks)}
        />
      </div>
      {faint.length > 0 && (
        <div className="advice">
          <p>
            {faint.length === 1 ? 'A text is' : `${faint.length} texts are`} hard to read on this
            paper. Leave it if you mean it.
          </p>
          <div className="pair">
            <Button label="Show" hint="Selects them." onClick={() => editor.select(faint)} />
            <Button
              label="Make them readable"
              hint="Prints them in the main ink, or in one like it with more contrast."
              onClick={() => editor.edit('Make words readable', clearWords)}
            />
          </div>
        </div>
      )}
      <fieldset className="tones">
        <legend>Print in fewer colours</legend>
        {TONES.map(({ tones, name, hint }) => (
          <Button
            key={tones}
            label={name}
            hint={hint}
            onClick={() =>
              editor.edit(`Print in ${name.toLowerCase()}`, (now) =>
                setPalette(now, { id: 'custom', ...toned(now.palette, tones) }),
              )
            }
          />
        ))}
      </fieldset>
    </Section>
  );
}

const NO_FINISH = { id: 'none', name: 'None', hint: 'Flat, even ink on smooth stock.' };

function Finish({ editor, view }: PanelProps) {
  const finish = finishOf(view.doc);
  return (
    <Section lone part="Print" title="Print finish">
      <Choice<string>
        label="Print finish"
        className="keys keys-wrap"
        value={finish ?? ''}
        options={[NO_FINISH, ...FINISHES].map(({ id, name, hint }) => ({ id, name, hint }))}
        onChange={(id) => editor.edit('Change print finish', (now) => setFinish(now, id))}
      />
      {finish !== 'none' && (
        <p className="quiet">
          Its surfaces are layers of their own. Hide, change or remove any of them in the list. This
          is a look, not a proof of a real press.
        </p>
      )}
    </Section>
  );
}

function MotionPart({ editor, view, session, moment, onFilm }: SheetProps) {
  const { how, length, depth, easing, direction, phase, still } = motionOf(view.doc);
  const { range, sound } = view.doc;
  const seconds = (range.to - range.from) * (session.sound(sound?.id)?.map.duration ?? 0);
  const change = (label: string, part: Partial<Motion>, gesture?: string) =>
    editor.edit(label, (now) => setMotion(now, part), gesture);
  const percent = { min: 0, max: 100, step: 1, unit: '%' } as const;
  return (
    <Section lone part="Motion" title="Motion">
      <Choice<MotionId>
        label="Motion"
        value={how}
        options={MOTIONS}
        onChange={(id) => change('Change motion', { how: id })}
      />
      <Fader
        label={how === 'pulse' ? 'Slowness' : 'Length'}
        hint={
          how === 'pulse'
            ? 'How slowly it answers to loud and quiet.'
            : 'How long a mark takes to come and go, as a share of the passage.'
        }
        value={Math.round(length * 100)}
        rest={8}
        {...percent}
        min={1}
        onChange={(value) => change('Change motion', { length: value / 100 }, 'motion-length')}
      />
      <Fader
        label="Depth"
        hint="How far the drawing goes away where it is not heard. At 100% nothing of it is left."
        value={Math.round(depth * 100)}
        rest={100}
        {...percent}
        onChange={(value) => change('Change motion', { depth: value / 100 }, 'motion-depth')}
      />
      <p className="field-label" aria-hidden="true">
        How marks come and go
      </p>
      <Choice<EasingId>
        label="How marks come and go"
        value={easing}
        options={EASINGS}
        onChange={(id) => change('Change motion', { easing: id })}
      />
      <Pick<Direction>
        label="Direction"
        hint={DIRECTIONS.find(({ id }) => id === direction)?.hint ?? ''}
        value={direction}
        groups={[{ options: DIRECTIONS.map(({ id, name }) => ({ id, name })) }]}
        onChange={(id) => change('Change motion', { direction: id })}
      />
      <Fader
        label="Starts at"
        hint="The moment of the drawing that the start of the sound shows. It goes round from there."
        value={Math.round(phase * 100)}
        rest={0}
        {...percent}
        onChange={(value) => change('Change motion', { phase: value / 100 }, 'motion-phase')}
      />
      {still === null ? (
        <>
          <Button
            className="hold"
            label="Keep this moment"
            hint="The sheet stays as it is at the playhead, on the screen and in every file."
            disabled={!sound}
            onClick={() => change('Keep a moment', { still: moment() })}
          />
          <p className="quiet">
            Play the sound to see the artwork move. A moment that you keep is a sheet like any
            other.
          </p>
        </>
      ) : (
        <>
          <Fader
            label={`Kept at ${formatDuration(still * seconds)}`}
            hint="The moment of the passage that the sheet shows."
            value={Math.round(still * 1000) / 10}
            rest={100}
            {...percent}
            step={0.1}
            onChange={(value) => change('Move the moment', { still: value / 100 }, 'motion-still')}
          />
          <Button
            className="hold"
            label="Show the whole drawing"
            onClick={() => change('Show the whole drawing', { still: null })}
          />
        </>
      )}
      <Button
        className="hold"
        label="Save in motion"
        hint="A film with its sound, or numbered pictures."
        onClick={onFilm}
      />
    </Section>
  );
}

const TONES: readonly { tones: Tones; name: string; hint: string }[] = [
  { tones: 1, name: 'One', hint: 'Every ink becomes a tint of the main ink.' },
  { tones: 2, name: 'Two', hint: 'The first two inks, and steps between them for all others.' },
  { tones: 3, name: 'Three', hint: 'The first three inks, and steps between them for all others.' },
];

interface PaletteColourProps {
  label: string;
  hint: string;
  value: string;
  /** What it is printed on, to say whether words can be read. */
  paper?: string;
  /** Makes it the main ink, where it is not. */
  onMain?: (() => void) | false;
  extra?: ReactNode;
  onChange(hex: string, held: boolean): void;
}

/** A colour of the palette, as a bar of itself that opens the mixer. The code on it can be typed. */
function PaletteColour(props: PaletteColourProps) {
  const { label, hint, value, paper, onMain, extra, onChange } = props;
  /** Another ink takes this place when this one becomes the main ink, and is mixed from there. */
  const [turn, setTurn] = useState(0);
  const row = useRef<HTMLDivElement>(null);
  const { compact, place } = useInPlace(22, row);
  return (
    <div
      ref={row}
      className="ink"
      style={{ '--ink-here': value, '--on-ink': plainOn(value) } as React.CSSProperties}
    >
      <Popover.Root>
        <Popover.Trigger className="ink-bar" aria-label={`Mix ${label.toLowerCase()}`} />
        <Popover.Portal>
          <Popover.Positioner className="popup-positioner" {...place}>
            <Popover.Popup className="popup paint-popup" data-in-place={compact || undefined}>
              <PopupTop title={label} back={compact} />
              <Mixer key={turn} value={value} paper={paper} onChange={onChange} />
              {onMain && (
                <Button
                  className="hold"
                  label="Make this the main ink"
                  onClick={() => {
                    onMain();
                    setTurn(turn + 1);
                  }}
                />
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      <HexField {...{ label, hint, value }} onChange={(hex) => onChange(hex, true)} />
      {extra}
    </div>
  );
}

function Details({ editor, view }: PanelProps) {
  const { details } = view.doc;
  return (
    <Section lone part="Words" title="Words">
      <div className="details">
        {DETAIL_FIELDS.map(({ id, name }) => (
          <TextField
            key={id}
            label={name}
            hint={`Shown wherever a text holds {${id}}.`}
            value={details[id] ?? ''}
            maxLength={LIMITS.line}
            onChange={(value) =>
              editor.edit('Edit words', (now) => setDetail(now, id, value), `detail ${id}`)
            }
          />
        ))}
      </div>
      <Unprinted view={view} />
    </Section>
  );
}

function GridPart({ editor, view }: PanelProps) {
  const { grid, guides, page } = view.doc;
  const change = (part: Partial<Doc['grid']>) =>
    editor.edit('Change grid', (now) => ({ ...now, grid: { ...now.grid, ...part } }));
  const lines = guides.across.length + guides.down.length;
  return (
    <Section part="Sheet" title="Grid and guides" open={false}>
      <Toggle
        label="Show the grid"
        hint="Columns, rows and baselines to line things up with. They are never printed."
        checked={grid.shown}
        onChange={(shown) => change({ shown })}
      />
      <div className="nums">
        <Num
          label="Columns"
          {...{ digits: 0, min: 1, max: 48 }}
          value={grid.columns}
          onCommit={(columns) => change({ columns: Math.round(columns) })}
        />
        <Num
          label="Rows"
          {...{ digits: 0, min: 1, max: 48 }}
          value={grid.rows}
          onCommit={(rows) => change({ rows: Math.round(rows) })}
        />
        <Length
          page={page.unit}
          label="Gutter"
          hint="Space between columns and between rows."
          {...{ min: 0, max: page.width / 4 }}
          value={grid.gutter}
          onCommit={(gutter) => change({ gutter })}
        />
        <Length
          page={page.unit}
          label="Baseline"
          hint="Distance between the lines that type stands on. 0 is off."
          {...{ min: 0, max: page.height / 2 }}
          value={grid.baseline}
          onCommit={(baseline) => change({ baseline })}
        />
      </div>
      {(['x', 'y'] as const).map((axis) =>
        guidesOf(view.doc, axis).map((at, i) => {
          const name = `${axis === 'x' ? 'Upright' : 'Level'} guide ${i + 1}`;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a guide is known by its place in the list
            <div key={`${axis}${i}`} className="guide">
              <Length
                sign={axis === 'x' ? 'X' : 'Y'}
                label={name}
                page={page.unit}
                value={at}
                onCommit={(to) => editor.edit('Move guide', (now) => moveGuide(now, axis, i, to))}
              />
              <Button
                bare
                label={`Remove ${name.toLowerCase()}`}
                icon={<XIcon size={14} />}
                onClick={() => editor.edit('Remove guide', (now) => dropGuide(now, axis, i))}
              />
            </div>
          );
        }),
      )}
      <div className="pair">
        <Button
          className="hold"
          label="Upright guide"
          icon={<PlusIcon size={14} />}
          onClick={() => editor.edit('Add guide', (now) => addGuide(now, 'x', page.width / 2))}
        />
        <Button
          className="hold"
          label="Level guide"
          icon={<PlusIcon size={14} />}
          onClick={() => editor.edit('Add guide', (now) => addGuide(now, 'y', page.height / 2))}
        />
      </div>
      {lines > 1 && (
        <Button
          className="hold"
          label={`Remove all ${lines} guides`}
          onClick={() =>
            editor.edit('Remove guides', (now) => ({ ...now, guides: { across: [], down: [] } }))
          }
        />
      )}
    </Section>
  );
}
