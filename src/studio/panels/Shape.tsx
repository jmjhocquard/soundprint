import type { Leaf, ShapeKind, ShapeObject } from '../../doc/types.ts';
import { adjust } from '../../editor/adjust.ts';
import * as shapes from '../../editor/shape.ts';
import { Choice, Fader } from '../controls.tsx';
import { Length, Num, Pick, Section } from '../fields.tsx';
import { PaintField } from '../PaintField.tsx';
import { shared } from '../shared.ts';
import type { PanelProps } from './Position.tsx';

interface ShapeProps extends PanelProps {
  /** As they are seen. At least one. */
  objects: readonly ShapeObject[];
}

const CAPS: readonly { id: shapes.Cap; name: string; hint: string }[] = [
  { id: 'butt', name: 'Flat', hint: 'The line ends exactly at its ends.' },
  { id: 'round', name: 'Round', hint: 'The line ends in half a circle.' },
  { id: 'square', name: 'Square', hint: 'The line ends half its width later.' },
];

/** The outline of a shape and its colours. */
export function ShapePanel({ editor, view, objects }: ShapeProps) {
  const { palette, page } = view.doc;
  const [first] = objects as readonly [ShapeObject, ...ShapeObject[]];
  const short = Math.min(page.width, page.height);
  const edit = (
    label: string,
    change: (object: ShapeObject) => ShapeObject,
    gesture?: string,
  ): void =>
    editor.edit(
      label,
      (now, seen) =>
        adjust(now, seen, view.selection, (leaf: Leaf) =>
          leaf.kind === 'shape' ? change(leaf) : leaf,
        ),
      gesture,
    );
  const shape = shared(objects, (object) => object.shape);
  const open = shape === 'line' || shape === 'arc';
  const lined = objects.some(({ stroke }) => stroke !== 'none');
  const dash = shapes.dashOf(first);
  return (
    <>
      <Section part="Shape" title="Shape">
        <Pick<ShapeKind>
          label="Kind"
          value={shape}
          groups={[{ options: shapes.KINDS.filter(({ id }) => id !== 'path' || shape === 'path') }]}
          onChange={(next) =>
            edit('Change shape', (object) => shapes.setKind(object, next, short * 0.002))
          }
        />
        {shape === 'rect' && (
          <div className="nums">
            <Length
              label="Corner radius"
              page={page.unit}
              min={0}
              max={Math.max(page.width, page.height)}
              value={shared(objects, ({ corner }) => corner ?? 0)}
              onCommit={(corner) => edit('Round corners', (object) => ({ ...object, corner }))}
            />
          </div>
        )}
        {(shape === 'polygon' || shape === 'star') && (
          <div className="nums">
            <Num
              label={shape === 'star' ? 'Points' : 'Corners'}
              {...{ digits: 0, min: 3, max: 60 }}
              value={shared(objects, ({ points }) => points ?? (shape === 'star' ? 5 : 6))}
              onCommit={(points) =>
                edit('Change corners', (object) => ({ ...object, points: Math.round(points) }))
              }
            />
          </div>
        )}
        {shape === 'star' && (
          <Fader
            label="Depth"
            hint="How far the notches between the points reach towards the middle."
            value={Math.round((1 - (first.inner ?? 0.45)) * 100)}
            rest={55}
            {...{ min: 0, max: 98, step: 1, unit: '%' }}
            onChange={(depth) =>
              edit('Change depth', (object) => ({ ...object, inner: 1 - depth / 100 }), 'inner')
            }
          />
        )}
        {shape === 'arc' && (
          <Fader
            label="Sweep"
            hint="How far round the arc goes, clockwise from the top."
            value={first.inner ?? 180}
            rest={270}
            {...{ min: 1, max: 360, step: 1, unit: '°' }}
            onChange={(inner) => edit('Change sweep', (object) => ({ ...object, inner }), 'inner')}
          />
        )}
      </Section>
      <Section part="Colour" title="Fill and outline">
        {shape !== 'line' && (
          <PaintField
            label="Fill"
            hint="The colour inside the shape."
            value={shared(objects, ({ fill }) => fill)}
            palette={palette}
            onChange={(fill, held) =>
              edit('Change fill', (object) => ({ ...object, fill }), held ? 'fill' : undefined)
            }
          />
        )}
        <PaintField
          label={open ? 'Line' : 'Outline'}
          hint={open ? 'The colour of the line.' : 'A line along the edge of the shape.'}
          value={shared(objects, ({ stroke }) => stroke)}
          palette={palette}
          needed={shape === 'line'}
          onChange={(stroke, held) =>
            edit(
              'Change outline',
              (object) => ({
                ...object,
                stroke,
                strokeWidth: object.strokeWidth || short * 0.002,
              }),
              held ? 'stroke' : undefined,
            )
          }
        />
        {lined && (
          <>
            <div className="nums">
              <Length
                label="Line width"
                page={page.unit}
                min={0}
                max={Math.max(page.width, page.height)}
                value={shared(objects, ({ strokeWidth }) => strokeWidth)}
                onCommit={(strokeWidth) =>
                  edit('Change line width', (object) => ({ ...object, strokeWidth }))
                }
              />
            </div>
            <Pick<shapes.Dash>
              label="Pattern"
              hint="Dashes and dots grow with the width of the line."
              value={dash}
              other="Own pattern"
              groups={[{ options: shapes.DASHES }]}
              onChange={(next) => edit('Change dashes', (object) => shapes.setDash(object, next))}
            />
            {(open || dash !== 'solid') && (
              <Choice<shapes.Cap>
                label="Line ends"
                value={first.cap ?? 'butt'}
                options={CAPS}
                onChange={(cap) => edit('Change line ends', (object) => ({ ...object, cap }))}
              />
            )}
          </>
        )}
      </Section>
    </>
  );
}
