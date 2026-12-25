import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { EyeIcon } from '@phosphor-icons/react/dist/csr/Eye';
import { EyeSlashIcon } from '@phosphor-icons/react/dist/csr/EyeSlash';
import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';
import { LockSimpleOpenIcon } from '@phosphor-icons/react/dist/csr/LockSimpleOpen';
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';
import * as act from '../../editor/actions.ts';
import type { Editor, View } from '../../editor/editor.ts';
import { nameOf } from '../../editor/names.ts';
import { type Drop, dropAt, type Row, rowsOf } from '../../editor/rows.ts';
import { groupsAround, moveTo } from '../../editor/tree.ts';
import { KindIcon } from '../KindIcon.tsx';

interface LayersProps {
  editor: Editor;
  view: View;
  onEnter(id: string): void;
}

/** Everything on the sheet, the front one first. */
export function Layers({ editor, view, onEnter }: LayersProps) {
  const { doc, shown, selection } = view;
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [naming, setNaming] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const held = useRef<{ x: number; y: number; ids: readonly string[]; moving: boolean } | null>(
    null,
  );
  /** Where a selection with Shift starts from. */
  const from = useRef<string | null>(null);

  // What is selected on the sheet has to be seen here.
  const around = new Set(selection.flatMap((id) => groupsAround(doc, id).map((group) => group.id)));
  const shut = new Set([...closed].filter((id) => !around.has(id)));
  const rows = rowsOf(doc, shut);

  const choose = (row: Row, { shift, more }: { shift: boolean; more: boolean }) => {
    const { id } = row.object;
    if (shift && from.current !== null) {
      const [a, b] = [from.current, id].map((one) => rows.findIndex((r) => r.object.id === one));
      if (a !== undefined && b !== undefined && a >= 0) {
        const span = rows.slice(Math.min(a, b), Math.max(a, b) + 1);
        editor.select(span.map(({ object }) => object.id));
        return;
      }
    }
    from.current = id;
    if (!more) editor.select([id], row.parent);
    else if (selection.includes(id)) editor.select(selection.filter((one) => one !== id));
    else editor.select([...selection, id], row.parent);
  };

  const find = ({ clientY }: PointerEvent): Drop | null => {
    const items = [...(list.current?.children ?? [])];
    for (const [at, item] of items.entries()) {
      const { top, bottom, height } = item.getBoundingClientRect();
      if (clientY < top && at > 0) continue;
      if (clientY <= bottom || at === items.length - 1) {
        return dropAt(rows, at, Math.max(0, Math.min(1, (clientY - top) / height)), shut);
      }
    }
    return null;
  };

  const press = (event: PointerEvent, row: Row) => {
    if (event.button !== 0 || event.pointerType === 'touch') return;
    const { id } = row.object;
    const ids = selection.includes(id) ? selection : [id];
    held.current = { x: event.clientX, y: event.clientY, ids, moving: false };
  };
  const move = (event: PointerEvent) => {
    const { current } = held;
    if (!current) return;
    if (!current.moving) {
      if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < 5) return;
      current.moving = true;
      list.current?.setPointerCapture(event.pointerId);
    }
    setDrop(find(event));
  };
  const release = () => {
    const { current } = held;
    held.current = null;
    setDrop(null);
    if (!current?.moving || !drop) return;
    editor.edit('Reorder', (now) => moveTo(now, current.ids, drop.parent, drop.under));
  };

  const walk = (event: KeyboardEvent, at: number) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    const row = rows[at] as Row;
    const group = row.object.kind === 'group' ? row.object.id : null;
    if (step) {
      const next = rows[at + step];
      if (next) {
        choose(next, { shift: event.shiftKey, more: false });
        const items = list.current?.children;
        items?.[at + step]?.querySelector<HTMLElement>('.layer-name')?.focus();
      }
    } else if (event.key === 'F2') setNaming(row.object.id);
    else if (group && event.key === 'ArrowRight') toggle(group, false);
    else if (group && event.key === 'ArrowLeft') toggle(group, true);
    else if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
  };
  const toggle = (id: string, shutIt: boolean) => {
    const next = new Set(closed);
    if (shutIt) next.add(id);
    else next.delete(id);
    setClosed(next);
  };

  if (rows.length === 0) {
    return <p className="layers-empty">Nothing on the sheet yet. Draw something with a tool.</p>;
  }
  return (
    <ul
      ref={list}
      className="layers"
      aria-label="Layers, front to back"
      data-keys
      data-moving={drop !== null || undefined}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={() => {
        held.current = null;
        setDrop(null);
      }}
    >
      {rows.map((row, at) => {
        const { object, depth } = row;
        const { id } = object;
        const name = nameOf(doc, shown, object);
        const chosen = selection.includes(id);
        // The layout can leave something out that a person has not hidden.
        const absent = object.kind !== 'group' && !object.hidden && shown.objects.get(id)?.hidden;
        const open = !shut.has(id);
        return (
          <li
            key={id}
            className="layer"
            style={{ '--depth': depth } as React.CSSProperties}
            data-chosen={chosen || undefined}
            data-faint={row.hidden || object.hidden || absent || undefined}
            data-drop={drop?.at === at ? drop.side : undefined}
            onPointerDown={(event) => press(event, row)}
          >
            {object.kind === 'group' ? (
              <button
                type="button"
                className="layer-fold"
                aria-label={`${open ? 'Close' : 'Open'} ${name}`}
                aria-expanded={open}
                onClick={() => toggle(id, open)}
              >
                <CaretRightIcon size={11} weight="bold" />
              </button>
            ) : (
              <span className="layer-fold" />
            )}
            <KindIcon object={object} />
            {naming === id ? (
              <NameField
                name={object.name ?? ''}
                like={name}
                onDone={(next) => {
                  setNaming(null);
                  if (next !== null) editor.edit('Rename', (now) => act.rename(now, id, next));
                }}
              />
            ) : (
              <button
                type="button"
                className="layer-name"
                aria-pressed={chosen}
                title={absent ? `${name}. The layout has no place for it.` : name}
                onClick={(event) =>
                  choose(row, { shift: event.shiftKey, more: event.ctrlKey || event.metaKey })
                }
                onDoubleClick={() => (object.kind === 'text' ? onEnter(id) : setNaming(id))}
                onKeyDown={(event) => walk(event, at)}
              >
                {name}
              </button>
            )}
            <LayerSwitch
              on={!!object.locked}
              inherited={row.locked}
              label={`Lock ${name}`}
              icon={
                object.locked || row.locked ? (
                  <LockSimpleIcon size={14} />
                ) : (
                  <LockSimpleOpenIcon size={14} />
                )
              }
              onClick={() =>
                editor.edit(object.locked ? 'Unlock' : 'Lock', (now) =>
                  act.lock(now, [id], !object.locked),
                )
              }
            />
            <LayerSwitch
              on={!!object.hidden}
              inherited={row.hidden}
              label={`Hide ${name}`}
              icon={
                object.hidden || row.hidden ? <EyeSlashIcon size={15} /> : <EyeIcon size={15} />
              }
              onClick={() =>
                editor.edit(object.hidden ? 'Show' : 'Hide', (now) =>
                  act.show(now, [id], !!object.hidden),
                )
              }
            />
          </li>
        );
      })}
    </ul>
  );
}

interface LayerSwitchProps {
  on: boolean;
  /** Decided by a group around it. */
  inherited: boolean;
  label: string;
  icon: React.ReactNode;
  onClick(): void;
}

const LayerSwitch = ({ on, inherited, label, icon, onClick }: LayerSwitchProps) => (
  <button
    type="button"
    className="layer-switch"
    aria-label={label}
    aria-pressed={on}
    data-inherited={inherited || undefined}
    title={label}
    onClick={onClick}
  >
    {icon}
  </button>
);

interface NameFieldProps {
  name: string;
  like: string;
  /** Null leaves it as it was. An empty name gives the described one back. */
  onDone(name: string | null): void;
}

function NameField({ name, like, onDone }: NameFieldProps) {
  const over = useRef(false);
  const done = (next: string | null) => {
    if (over.current) return;
    over.current = true;
    onDone(next);
  };
  return (
    <input
      type="text"
      className="layer-field"
      aria-label="Name of the layer"
      defaultValue={name}
      placeholder={like}
      maxLength={120}
      // biome-ignore lint/a11y/noAutofocus: it opens because someone asked to type a name
      autoFocus
      onFocus={({ target }) => target.select()}
      onBlur={({ target }) => done(target.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') done(event.currentTarget.value);
        if (event.key === 'Escape') done(null);
      }}
    />
  );
}
