import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowsClockwise';
import { CircleHalfIcon } from '@phosphor-icons/react/dist/csr/CircleHalf';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { FORMAT_GROUPS, UNITS } from '../../doc/formats.ts';
import { LAYOUTS } from '../../doc/layouts.ts';
import type { Strategy } from '../../doc/page.ts';
import { LIMITS } from '../../doc/read.ts';
import { DETAIL_FIELDS, type Doc, type LengthUnit } from '../../doc/types.ts';
import { addGuide, dropGuide, guidesOf, moveGuide } from '../../editor/guides.ts';
import * as pages from '../../editor/page.ts';
import { find } from '../../editor/tree.ts';
import { setDetail } from '../../editor/words.ts';
import { leavesOf } from '../../scene/evaluate.ts';
import { PALETTES, type TemplateId } from '../../sheet/options.ts';
import { Button, Choice, Fader, TextField, Toggle } from '../../studio/controls.tsx';
import { TemplatePlan } from '../../studio/icons.tsx';
import { ColourField } from '../ColourField.tsx';
import { Length, Num, Pick, Section } from '../fields.tsx';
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
  strategy: Strategy;
  onStrategy(strategy: Strategy): void;
}

/** The settings of the sheet itself, shown when nothing on it is selected. */
export function SheetPanel(props: SheetProps) {
  return (
    <>
      <Size {...props} />
      <Layout {...props} />
      <Colours {...props} />
      <Details {...props} />
      <GridPart {...props} />
    </>
  );
}

function Size({ editor, view, strategy, onStrategy }: SheetProps) {
  const { doc, shown } = view;
  const { page } = doc;
  const wide = pages.isWide(doc);
  const square = page.width === page.height;
  const { least, most } = LIMITS.page;
  const side = { page: page.unit, min: least, max: most };
  const change = (label: string, part: Partial<Doc['page']>) =>
    editor.edit(label, (now) => pages.setPage(now, part));
  const off = shown.notices.filter(({ kind }) => kind === 'outside').map(({ id }) => id);
  const custom = { id: 'custom', name: 'Custom size' };
  const longest = Math.min(page.width, page.height) / 2;
  return (
    <Section title="Size">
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
      <div className="nums nums-three">
        <Length
          page={page.unit}
          label="Margin"
          hint="Free space inside the edge. Layouts keep to it."
          {...{ min: 0, max: longest * 0.8 }}
          value={page.margin}
          onCommit={(margin) => change('Change margin', { margin })}
        />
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
          label="Safe"
          hint="A line inside the edge. Nothing important should be outside it. It is never printed."
          {...{ min: 0, max: longest * 0.8 }}
          value={page.safe}
          onCommit={(safe) => change('Change safe area', { safe })}
        />
      </div>
    </Section>
  );
}

function Layout({ editor, view }: PanelProps) {
  const { doc } = view;
  const { layout } = doc;
  const loose = leavesOf(doc.objects).filter(({ role, auto }) => role && !auto).length;
  return (
    <Section title="Layout">
      <Choice<string>
        label="Layout"
        className="plans"
        value={layout?.id ?? 'none'}
        options={[
          ...LAYOUTS.map(({ id, name, hint }) => ({
            ...{ id, name, hint },
            face: (
              <>
                <TemplatePlan id={id as TemplateId} />
                <span>{name}</span>
              </>
            ),
          })),
          {
            id: 'none',
            name: 'None',
            hint: 'Leaves everything where it is, for you to place.',
          },
        ]}
        onChange={(id) =>
          editor.edit('Change layout', (now, seen) =>
            pages.setLayout(now, seen, id === 'none' ? null : id),
          )
        }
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
          {loose > 0 && (
            <Button
              className="hold"
              label={`Take back ${loose === 1 ? 'one object' : `${loose} objects`} placed by hand`}
              onClick={() => editor.edit('Lay out again', pages.layAll)}
            />
          )}
        </>
      )}
    </Section>
  );
}

function Colours({ editor, view }: PanelProps) {
  const { palette } = view.doc;
  const { inks, paper } = palette;
  return (
    <Section
      title="Colours"
      extra={
        <div className="row-icons">
          <Button
            bare
            label="Swap paper and main ink"
            icon={<CircleHalfIcon size={16} />}
            onClick={() => editor.edit('Swap colours', pages.invert)}
          />
          <Button
            bare
            label="Move the inks on by one"
            icon={<ArrowsClockwiseIcon size={16} />}
            onClick={() => editor.edit('Move the inks on', pages.rotateInks)}
          />
        </div>
      }
    >
      <Choice<string>
        label="Palette"
        className="palettes"
        value={palette.id}
        options={PALETTES.map((option) => ({
          id: option.id as string,
          name: option.name,
          hint: option.name,
          face: (
            <span className="palette" style={{ background: option.paper }}>
              {option.inks.map((ink) => (
                <span key={ink} style={{ background: ink }} />
              ))}
            </span>
          ),
        }))}
        onChange={(id) => {
          const chosen = PALETTES.find((option) => option.id === id);
          if (!chosen) return;
          editor.edit('Change palette', (now) => ({
            ...now,
            palette: {
              id,
              paper: chosen.paper.toLowerCase(),
              inks: chosen.inks.map((ink) => ink.toLowerCase()),
            },
          }));
        }}
      />
      <div className="colours">
        <ColourField
          label="Paper"
          hint="The colour of the sheet."
          value={paper}
          onChange={(hex) =>
            editor.edit('Change paper', (now) => pages.setPaper(now, hex), 'paper')
          }
        />
        {inks.map((ink, i) => (
          <ColourField
            // biome-ignore lint/suspicious/noArrayIndexKey: an ink is its place in the palette
            key={i}
            label={i === 0 ? 'Main ink' : `Ink ${i + 1}`}
            hint="Everything printed in this ink changes with it."
            value={ink}
            onChange={(hex) =>
              editor.edit('Change ink', (now) => pages.setInk(now, i, hex), `ink ${i}`)
            }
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
      {inks.length < pages.MOST_INKS && (
        <Button
          className="hold"
          label="Add an ink"
          icon={<PlusIcon size={14} />}
          onClick={() => editor.edit('Add ink', pages.addInk)}
        />
      )}
    </Section>
  );
}

function Details({ editor, view }: PanelProps) {
  const { details } = view.doc;
  return (
    <Section title="Words">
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
    </Section>
  );
}

function GridPart({ editor, view }: PanelProps) {
  const { grid, guides, page } = view.doc;
  const change = (part: Partial<Doc['grid']>) =>
    editor.edit('Change grid', (now) => ({ ...now, grid: { ...now.grid, ...part } }));
  const lines = guides.across.length + guides.down.length;
  return (
    <Section title="Grid and guides" open={false}>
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
