import { AlignBottomIcon } from '@phosphor-icons/react/dist/csr/AlignBottom';
import { AlignCenterHorizontalIcon } from '@phosphor-icons/react/dist/csr/AlignCenterHorizontal';
import { AlignCenterVerticalIcon } from '@phosphor-icons/react/dist/csr/AlignCenterVertical';
import { AlignLeftIcon } from '@phosphor-icons/react/dist/csr/AlignLeft';
import { AlignRightIcon } from '@phosphor-icons/react/dist/csr/AlignRight';
import { AlignTopIcon } from '@phosphor-icons/react/dist/csr/AlignTop';
import { FlipHorizontalIcon } from '@phosphor-icons/react/dist/csr/FlipHorizontal';
import { FlipVerticalIcon } from '@phosphor-icons/react/dist/csr/FlipVertical';
import { SquareSplitHorizontalIcon } from '@phosphor-icons/react/dist/csr/SquareSplitHorizontal';
import { SquareSplitVerticalIcon } from '@phosphor-icons/react/dist/csr/SquareSplitVertical';
import { type ReactNode, useState } from 'react';
import type { Pin } from '../../doc/page.ts';
import { BLENDS, type Blend, type DocObject, type Leaf } from '../../doc/types.ts';
import * as act from '../../editor/actions.ts';
import type { Editor, View } from '../../editor/editor.ts';
import { boundsOfAll, handlesOf, keepsShape } from '../../editor/geometry.ts';
import { find, isHeld, leavesIn, update } from '../../editor/tree.ts';
import { COMMANDS, type Command, written } from '../commands.ts';
import { Button, Fader } from '../controls.tsx';
import { Length, Num, Pick, Section } from '../fields.tsx';
import { shared } from '../shared.ts';

export interface PanelProps {
  editor: Editor;
  view: View;
}

const ALIGN: readonly { command: Command; icon: ReactNode }[] = [
  { command: COMMANDS.alignLeft, icon: <AlignLeftIcon size={17} /> },
  { command: COMMANDS.alignCentre, icon: <AlignCenterHorizontalIcon size={17} /> },
  { command: COMMANDS.alignRight, icon: <AlignRightIcon size={17} /> },
  { command: COMMANDS.alignTop, icon: <AlignTopIcon size={17} /> },
  { command: COMMANDS.alignMiddle, icon: <AlignCenterVerticalIcon size={17} /> },
  { command: COMMANDS.alignBottom, icon: <AlignBottomIcon size={17} /> },
];
const SPREAD: readonly { command: Command; icon: ReactNode }[] = [
  { command: COMMANDS.spreadAcross, icon: <SquareSplitHorizontalIcon size={17} /> },
  { command: COMMANDS.spreadDown, icon: <SquareSplitVerticalIcon size={17} /> },
];
const FLIP: readonly { command: Command; icon: ReactNode }[] = [
  { command: COMMANDS.flipX, icon: <FlipHorizontalIcon size={17} /> },
  { command: COMMANDS.flipY, icon: <FlipVerticalIcon size={17} /> },
];

interface CommandKeyProps {
  editor: Editor;
  command: Command;
  icon: ReactNode;
}

const CommandKey = ({ editor, command, icon }: CommandKeyProps) => (
  <Button
    bare
    label={command.keys ? `${command.name} (${written(command.keys)})` : command.name}
    icon={icon}
    disabled={command.can ? !command.can(editor) : false}
    onClick={() => command.run(editor)}
  />
);

/** Where the selected objects are and how large, in numbers. */
export function Position({ editor, view }: PanelProps) {
  const { doc, shown, selection } = view;
  const { unit } = doc.page;
  const box = act.boxOf(doc, shown, selection);
  const leaf = selection.length === 1 ? shown.objects.get(selection[0] as string) : undefined;
  const [even, setEven] = useState(true);
  if (!box) {
    return (
      <Section part="Place" title="Position">
        <p className="quiet">
          {leaf?.hidden && leaf.auto
            ? 'The layout has no place for this. Choose another layout, or none, to see it.'
            : 'Hidden. Show it under Layers to place it.'}
        </p>
      </Section>
    );
  }
  const edges = boundsOfAll([{ place: box } as Leaf]);
  const held = selection.every((id) => isHeld(doc, id));
  const handles = leaf && handlesOf(leaf);
  // The words alone decide how high such a box is, and a line has no height.
  const tall = !handles || handles.some(({ x, y }) => x === 0 && y !== 0);
  const wide = !handles || handles.some(({ x, y }) => y === 0 && x !== 0);
  const tied = !leaf || even;
  const set = (what: act.Measure) => (value: number) =>
    editor.edit(
      what === 'turn' ? 'Turn' : what === 'x' || what === 'y' ? 'Move' : 'Resize',
      (now, seen) =>
        act.measure(
          now,
          seen,
          selection,
          what,
          value,
          tied || (leaf ? keepsShape(leaf) && !tall : false),
        ),
    );
  const inLayout =
    doc.layout !== null && leavesIn(doc, selection).some(({ role, auto }) => role && auto);
  return (
    <Section part="Place" title="Position">
      <div className="row-icons">
        {ALIGN.map(({ command, icon }) => (
          <CommandKey key={command.id} {...{ editor, command, icon }} />
        ))}
        {selection.length > 2 &&
          SPREAD.map(({ command, icon }) => (
            <CommandKey key={command.id} {...{ editor, command, icon }} />
          ))}
      </div>
      {COMMANDS.onLine.can?.(editor) && (
        <Button
          className="hold"
          label={COMMANDS.onLine.name}
          hint="The words run along the edge of the shape. The shape stays as it is."
          onClick={() => COMMANDS.onLine.run(editor)}
        />
      )}
      <div className="nums">
        <Length
          sign="X"
          label="Left"
          page={unit}
          disabled={held}
          value={edges?.left ?? null}
          onCommit={set('x')}
        />
        <Length
          sign="Y"
          label="Top"
          page={unit}
          disabled={held}
          value={edges?.top ?? null}
          onCommit={set('y')}
        />
        <Length
          sign="W"
          label="Width"
          page={unit}
          min={0.1}
          disabled={held || !wide}
          value={box.width}
          onCommit={set('width')}
        />
        <Length
          sign="H"
          label="Height"
          page={unit}
          min={0.1}
          disabled={held || !tall}
          value={box.height}
          onCommit={set('height')}
        />
        <Num
          sign="∠"
          label="Angle"
          unit="°"
          digits={1}
          disabled={held}
          value={box.turn}
          onCommit={set('turn')}
        />
        <div className="row-icons">
          {FLIP.map(({ command, icon }) => (
            <CommandKey key={command.id} {...{ editor, command, icon }} />
          ))}
        </div>
      </div>
      {leaf && tall && wide && (
        <label className="check">
          <input
            type="checkbox"
            checked={even}
            onChange={({ target }) => setEven(target.checked)}
          />
          Keep the proportions
        </label>
      )}
      {inLayout && (
        <p className="quiet">
          The layout places this. Moving it here or on the sheet takes it out.
        </p>
      )}
      {COMMANDS.outOfLayout.can(editor) && (
        <Button
          className="hold"
          label={COMMANDS.outOfLayout.name}
          onClick={() => COMMANDS.outOfLayout.run(editor)}
        />
      )}
      {COMMANDS.toLayout.can(editor) && (
        <Button
          className="hold"
          label="Put back in the layout"
          onClick={() => COMMANDS.toLayout.run(editor)}
        />
      )}
    </Section>
  );
}

type Held = Pin | 'auto';
const HOLDS: Record<'x' | 'y', readonly { id: Held; name: string }[]> = {
  x: [
    { id: 'auto', name: 'Nearest edge' },
    { id: 'start', name: 'Left edge' },
    { id: 'middle', name: 'Middle' },
    { id: 'end', name: 'Right edge' },
    { id: 'both', name: 'Both edges' },
  ],
  y: [
    { id: 'auto', name: 'Nearest edge' },
    { id: 'start', name: 'Top edge' },
    { id: 'middle', name: 'Middle' },
    { id: 'end', name: 'Bottom edge' },
    { id: 'both', name: 'Both edges' },
  ],
};

/** What the selected objects keep their distance to when the sheet gets another size. */
export function Holding({ editor, view }: PanelProps) {
  const { doc, shown, selection } = view;
  const objects = selection.flatMap((id) => find(doc, id) ?? []);
  // The outermost group moves as one, so what one inside it is held to would do nothing.
  const inner = objects.some(
    ({ id, kind }) => kind === 'group' && !doc.objects.some((object) => object.id === id),
  );
  if (inner) return null;
  /** Whether everything selected can be pulled along this axis. */
  const elastic = (axis: 'x' | 'y') =>
    objects.every(({ id }) => {
      const leaf = shown.objects.get(id);
      const handles = leaf && handlesOf(leaf);
      return handles?.some(({ x, y }) => (axis === 'x' ? y === 0 && x !== 0 : x === 0 && y !== 0));
    });
  const pick = (axis: 'x' | 'y', label: string) => {
    const value = shared(objects, ({ pins }): Held => pins?.[axis] ?? 'auto');
    const options = HOLDS[axis].filter(({ id }) => id !== 'both' || value === id || elastic(axis));
    return (
      <Pick<Held>
        label={label}
        hint="What this keeps its distance to when the sheet gets another shape. Held at both edges, it is stretched."
        value={value}
        groups={[{ options }]}
        onChange={(to) =>
          editor.edit('Hold to an edge', (now) =>
            act.pin(now, selection, axis, to === 'auto' ? undefined : to),
          )
        }
      />
    );
  };
  return (
    <Section part="Place" title="On another sheet" open={false}>
      {pick('x', 'Hold across')}
      {pick('y', 'Hold down')}
    </Section>
  );
}

const BLEND_NAMES: Record<Blend, string> = {
  normal: 'Normal',
  multiply: 'Multiply',
  screen: 'Screen',
  overlay: 'Overlay',
  darken: 'Darken',
  lighten: 'Lighten',
  'color-dodge': 'Colour dodge',
  'color-burn': 'Colour burn',
  'hard-light': 'Hard light',
  'soft-light': 'Soft light',
  difference: 'Difference',
  exclusion: 'Exclusion',
  hue: 'Hue',
  saturation: 'Saturation',
  color: 'Colour',
  luminosity: 'Luminosity',
};

/** How the selected objects mix with what lies under them. */
export function Mixing({ editor, view }: PanelProps) {
  const { doc, selection } = view;
  const objects = selection.flatMap((id) => find(doc, id) ?? []);
  const [first] = objects;
  if (!first) return null;
  const change = (label: string, part: { opacity?: number; blend?: Blend }, gesture?: string) =>
    editor.edit(
      label,
      (now) => update(now, selection, (object) => ({ ...object, ...part }) as DocObject),
      gesture,
    );
  const blend = objects.every((object) => object.blend === first.blend) ? first.blend : null;
  return (
    <Section part="Colour" title="Mixing">
      <Fader
        label="Opacity"
        hint="How much of what lies under it shows through."
        value={Math.round(first.opacity * 100)}
        rest={100}
        {...{ min: 0, max: 100, step: 1, unit: '%' }}
        onChange={(value) => change('Change opacity', { opacity: value / 100 }, 'opacity')}
      />
      <Pick<Blend>
        label="Blend"
        hint="How its colours mix with those under it."
        value={blend}
        groups={[{ options: BLENDS.map((id) => ({ id, name: BLEND_NAMES[id] })) }]}
        onChange={(next) => change('Change blend', { blend: next })}
      />
    </Section>
  );
}
