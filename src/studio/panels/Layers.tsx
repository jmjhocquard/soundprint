import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { EyeIcon } from '@phosphor-icons/react/dist/csr/Eye';
import { EyeSlashIcon } from '@phosphor-icons/react/dist/csr/EyeSlash';
import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';
import { LockSimpleOpenIcon } from '@phosphor-icons/react/dist/csr/LockSimpleOpen';
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { FIGURES } from '../../doc/fields.ts';
import { formatOf, writeLength } from '../../doc/formats.ts';
import { DETAIL_FIELDS, type Doc, type DocObject } from '../../doc/types.ts';
import * as act from '../../editor/actions.ts';
import type { Editor, View } from '../../editor/editor.ts';
import { nameOf } from '../../editor/names.ts';
import { type Drop, dropAt, type Row, rowsOf } from '../../editor/rows.ts';
import { find as findObject, groupsAround, moveTo } from '../../editor/tree.ts';
import { showsOf } from '../../editor/words.ts';
import { KindIcon } from '../KindIcon.tsx';

interface LayersProps {
  editor: Editor;
  view: View;
  onEnter(id: string): void;
  /** Whether each press adds to the selection. */
  several: boolean;
  /** Whether the panel is on the screen. */
  open: boolean;
  /** Told the height, in pixels, that would show all of it with the tabs above. */
  onNeed(height: number): void;
}

/** Everything on the sheet, the front one first. */
export function Layers({ editor, view, several, open, onEnter, onNeed }: LayersProps) {
  const { doc, shown, selection } = view;
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [naming, setNaming] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [apart, setApart] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  /** The rows on the screen, in the order of `rows`, however deep they lie. */
  const lines = () => [...(list.current?.querySelectorAll<HTMLElement>('.layer') ?? [])];
  const rowOf = (target: EventTarget): Row | undefined => {
    const id = target instanceof Element && target.closest('.layer')?.getAttribute('data-layer');
    return rows.find(({ object }) => object.id === id);
  };
  const held = useRef<{ x: number; y: number; ids: readonly string[]; moving: boolean } | null>(
    null,
  );
  /** Where a selection with Shift starts from. */
  const from = useRef<string | null>(null);
  const about = useId();
  /** The row whose name was typed, which has the keyboard again after that. */
  const named = useRef<string | null>(null);
  useEffect(() => {
    if (naming !== null || named.current === null) return;
    const row = `[data-layer="${CSS.escape(named.current)}"] .layer-name`;
    named.current = null;
    list.current?.querySelector<HTMLElement>(row)?.focus();
  }, [naming]);

  useLayoutEffect(() => {
    const panel = list.current?.closest('.desk-side');
    if (!open || !list.current || !panel) return;
    const [top, sheet] = ['.panel-top', '.layer-sheet'].map(
      (one) => panel.querySelector<HTMLElement>(one)?.offsetHeight ?? 0,
    ) as [number, number];
    onNeed(top + list.current.scrollHeight + sheet + 8);
  });
  // It opens at what is selected. With nothing selected that is the sheet, which has the artwork and the title above it.
  useLayoutEffect(() => {
    if (!open) return;
    const chosen = list.current?.querySelector('.layer[data-chosen]');
    for (const box of [list.current, list.current?.closest('.side-body')]) {
      if (!box) continue;
      const over = chosen
        ? chosen.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom
        : box.scrollHeight;
      if (over > 0) box.scrollTop += over;
    }
  }, [open]);

  // What is selected on the sheet has to be seen here.
  const around = new Set(selection.flatMap((id) => groupsAround(doc, id).map((group) => group.id)));
  const shut = new Set([...closed].filter((id) => !around.has(id)));
  /** Left out by the layout, not by a person: such things lie apart, where they are in nobody's way. */
  const absent = ({ object }: Row) =>
    object.kind !== 'group' && !object.hidden && !!shown.objects.get(object.id)?.hidden;
  const all = rowsOf(doc, shut);
  const left = all.filter((row) => row.parent === null && absent(row));
  const seeLeft = apart || left.some(({ object }) => selection.includes(object.id));
  const rows = [...all.filter((row) => !left.includes(row)), ...(seeLeft ? left : [])];
  // One stop for Tab in the whole list. The arrow keys go on from there.
  const stop = rows.find(({ object }) => selection.includes(object.id)) ?? rows[0];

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
    const items = lines();
    for (const [at, item] of items.entries()) {
      const { top, bottom, height } = item.getBoundingClientRect();
      if (clientY < top && at > 0) continue;
      if (clientY <= bottom || at === items.length - 1) {
        return dropAt(rows, at, Math.max(0, Math.min(1, (clientY - top) / height)), shut);
      }
    }
    return null;
  };

  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  const press = (event: PointerEvent, row: Row) => {
    const { id } = row.object;
    if (event.pointerType === 'touch') {
      // A finger that rests opens the menu, which has to be about this row.
      clearTimeout(rest.current);
      rest.current = setTimeout(
        () => !selection.includes(id) && editor.select([id], row.parent),
        400,
      );
      return;
    }
    if (event.button !== 0) return;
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
  const release = (event: PointerEvent) => {
    clearTimeout(rest.current);
    const { current } = held;
    held.current = null;
    setDrop(null);
    if (!current?.moving) return;
    // The mark in the list can be late when a hand is quick. Where it lets go is what counts.
    const onto = find(event);
    if (!onto) return;
    editor.edit('Reorder', (now) => moveTo(now, current.ids, onto.parent, onto.under));
  };

  const walk = (event: KeyboardEvent, at: number) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    const row = rows[at] as Row;
    const group = row.object.kind === 'group' ? row.object.id : null;
    // The browser presses the button. The sheet would play its sound.
    if (event.key === ' ') return event.stopPropagation();
    // On a row that is selected, Enter goes on to the sheet and opens the object.
    if (event.key === 'Enter' && !selection.includes(row.object.id)) {
      event.preventDefault();
      return choose(row, { shift: event.shiftKey, more: event.ctrlKey || event.metaKey });
    }
    if (step) {
      const next = rows[at + step];
      if (next) {
        choose(next, { shift: event.shiftKey, more: false });
        lines()[at + step]?.querySelector<HTMLElement>('.layer-name')?.focus();
      }
    } else if (event.key === 'F2') setNaming(row.object.id);
    else if (group && event.key === 'ArrowRight' && shut.has(group)) toggle(group, false);
    else if (event.key === 'ArrowRight') {
      event.currentTarget.parentElement?.querySelector<HTMLElement>('.layer-switch')?.focus();
    } else if (group && event.key === 'ArrowLeft') toggle(group, true);
    else if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
  };
  /** From the lock to the eye, and back to the name. */
  const aside = (event: KeyboardEvent) => {
    const { target, key } = event;
    if (!(target instanceof Element) || !target.matches('.layer-switch')) return;
    const line = target.closest('.layer');
    const stops = [...(line?.querySelectorAll<HTMLElement>('.layer-name, .layer-switch') ?? [])];
    const way = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
    if (!way) return;
    stops[stops.indexOf(target as HTMLElement) + way]?.focus();
    event.preventDefault();
  };
  /** What cannot be read from the name: what it shows, where it is, and why it is not seen. */
  const factsOf = (row: Row, out: boolean, role: string | null) => {
    const group = row.parent === null ? null : findObject(doc, row.parent);
    return [
      role && `${role}.`,
      group && `In ${nameOf(doc, shown, group)}.`,
      row.hidden && 'Hidden with its group.',
      row.locked && 'Locked with its group.',
      out && 'The layout has no place for it.',
    ]
      .filter(Boolean)
      .join(' ');
  };
  const toggle = (id: string, shutIt: boolean) => {
    const next = new Set(closed);
    if (shutIt) next.add(id);
    else next.delete(id);
    setClosed(next);
  };

  if (rows.length === 0) {
    return (
      <>
        <p className="layers-empty">Nothing on the sheet yet. Draw something with a tool.</p>
        <SheetRow {...{ editor, view }} />
      </>
    );
  }
  /** What lies in a group, or on the sheet itself. A group has a list of its own inside its item. */
  const branch = (parent: string | null, away = false): React.ReactNode =>
    [...rows.entries()]
      .filter(([, row]) => row.parent === parent && left.includes(row) === away)
      .map(([at, row]) => {
        const { object, depth } = row;
        const { id } = object;
        const name = nameOf(doc, shown, object);
        const chosen = selection.includes(id);
        const out = absent(row);
        const open = !shut.has(id);
        const { rank, role } = standing(object, name);
        const facts = factsOf(row, out, role);
        return (
          <li key={id}>
            <div
              className="layer"
              style={{ '--depth': depth } as React.CSSProperties}
              data-rank={rank}
              data-chosen={chosen || undefined}
              data-faint={row.hidden || object.hidden || out || undefined}
              data-drop={drop?.at === at ? drop.side : undefined}
              data-layer={id}
            >
              {object.kind === 'group' ? (
                <button
                  type="button"
                  className="layer-fold"
                  tabIndex={-1}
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
                  onDone={(next, byKey) => {
                    setNaming(null);
                    // Not when somebody has already gone on to something else.
                    if (byKey) named.current = id;
                    if (next !== null) editor.edit('Rename', (now) => act.rename(now, id, next));
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="layer-name"
                  data-keys
                  tabIndex={row === stop ? 0 : -1}
                  aria-describedby={facts ? `${about}-${at}` : undefined}
                  aria-pressed={chosen}
                  title={out ? `${name}. The layout has no place for it.` : name}
                  onClick={(event) =>
                    choose(row, {
                      shift: event.shiftKey,
                      more: several || event.ctrlKey || event.metaKey,
                    })
                  }
                  onDoubleClick={() => (object.kind === 'text' ? onEnter(id) : setNaming(id))}
                  onKeyDown={(event) => walk(event, at)}
                >
                  {name}
                </button>
              )}
              {facts && (
                <span id={`${about}-${at}`} className="unseen">
                  {facts}
                </span>
              )}
              {role && naming !== id && (
                <span className="layer-role" aria-hidden="true">
                  {role}
                </span>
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
            </div>
            {object.kind === 'group' && open && object.children.length > 0 && <ul>{branch(id)}</ul>}
          </li>
        );
      });
  return (
    <>
      <ul
        ref={list}
        className="layers"
        aria-label="Layers, front to back"
        data-moving={drop !== null || undefined}
        onPointerDown={(event) => {
          const row = rowOf(event.target);
          if (row) press(event, row);
        }}
        onKeyDown={aside}
        // The menu is about what is selected, so that has to be the row under it.
        onContextMenu={({ target }) => {
          const row = rowOf(target);
          if (!row || selection.includes(row.object.id)) return;
          choose(row, { shift: false, more: false });
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={() => {
          clearTimeout(rest.current);
          held.current = null;
          setDrop(null);
        }}
      >
        {branch(null)}
        {left.length > 0 && (
          <li>
            <button
              type="button"
              className="layers-left"
              aria-expanded={seeLeft}
              onClick={() => {
                setApart(!seeLeft);
                // What is selected would hold the list open.
                if (seeLeft) {
                  editor.select(
                    selection.filter((id) => !left.some(({ object }) => object.id === id)),
                  );
                }
              }}
            >
              <CaretRightIcon size={11} weight="bold" />
              Not in this layout
              <span>{left.length}</span>
            </button>
          </li>
        )}
        {branch(null, true)}
      </ul>
      <SheetRow {...{ editor, view }} />
    </>
  );
}

/** The artwork and the title carry a sheet. The figures measured in the sound are its small print. */
function standing(
  object: DocObject,
  name: string,
): { rank: 'lead' | 'small' | undefined; role: string | null } {
  if (object.kind === 'art') return { rank: 'lead', role: null };
  if (object.kind !== 'text') return { rank: undefined, role: null };
  const shows = showsOf(object.text);
  const detail = DETAIL_FIELDS.find(({ id }) => id === shows)?.name;
  const figure = FIGURES.find(({ id }) => id === shows)?.label;
  const role = detail ?? figure ?? null;
  return {
    rank: shows === 'title' ? 'lead' : figure ? 'small' : undefined,
    // "Attacks 192" says it already.
    role: role && !(figure && name.toLowerCase().startsWith(role.toLowerCase())) ? role : null,
  };
}

const sizeOf = ({ page: { format, width, height, unit } }: Doc) =>
  formatOf(format)?.name ??
  `${writeLength(width, unit).replace(/ \S+$/, '')} × ${writeLength(height, unit)}`;

/** What everything lies on. It is no layer: it stays at the bottom, and cannot be moved or hidden. */
function SheetRow({ editor, view }: Pick<LayersProps, 'editor' | 'view'>) {
  const { doc, selection } = view;
  const { width, height } = doc.page;
  const none = () => editor.select([], null);
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lift = () => clearTimeout(rest.current);
  return (
    <button
      type="button"
      className="layer-sheet"
      aria-pressed={selection.length === 0}
      data-hint="The paper under all of it. Its settings are the size, the words, the colours and the print."
      onClick={none}
      onContextMenu={none}
      // A finger that rests opens the menu, which must not be about what was selected before.
      onPointerDown={({ pointerType }) => {
        lift();
        if (pointerType === 'touch') rest.current = setTimeout(none, 400);
      }}
      onPointerUp={lift}
      onPointerCancel={lift}
    >
      <span
        className="layer-paper"
        style={{ background: doc.palette.paper, aspectRatio: `${width} / ${height}` }}
      />
      <span className="layer-sheet-name">Sheet</span>
      <span className="layer-role">{sizeOf(doc)}</span>
    </button>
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
    tabIndex={-1}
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
  onDone(name: string | null, byKey: boolean): void;
}

function NameField({ name, like, onDone }: NameFieldProps) {
  const over = useRef(false);
  const done = (next: string | null, byKey = false) => {
    if (over.current) return;
    over.current = true;
    onDone(next, byKey);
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
        if (event.key === 'Enter') done(event.currentTarget.value, true);
        if (event.key === 'Escape') done(null, true);
      }}
    />
  );
}
