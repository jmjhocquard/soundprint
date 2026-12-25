import { ContextMenu } from '@base-ui/react/context-menu';
import type { ReactElement } from 'react';
import type { Editor } from '../editor/editor.ts';
import { COMMANDS, type Command, written } from './commands.ts';

const C = COMMANDS;
/** Only what can be done right now is listed, so the menu stays short. */
const PARTS: readonly (readonly Command[])[] = [
  [C.toLayout, C.outOfLayout],
  [C.duplicate, C.remove],
  [C.group, C.mask, C.onLine, C.ungroup],
  [C.front, C.forward, C.backward, C.back, C.intoGroup, C.outOfGroup],
  [C.flipX, C.flipY],
  [C.lock, C.unlock, C.hide],
  [C.selectAll],
];

interface ObjectMenuProps {
  editor: Editor;
  /** What is pressed to open it. */
  children: ReactElement;
  onOpen?(): void;
}

/** What can be done with the selection, on a right click or a long press. */
export function ObjectMenu({ editor, children, onOpen }: ObjectMenuProps) {
  const parts = PARTS.map((part) => part.filter(({ can }) => !can || can(editor))).filter(
    (part) => part.length > 0,
  );
  return (
    <ContextMenu.Root onOpenChange={(open) => open && onOpen?.()}>
      <ContextMenu.Trigger render={children} />
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="popup-positioner">
          <ContextMenu.Popup className="popup menu menu-narrow">
            {parts.map((part, i) => (
              <ContextMenu.Group key={part[0]?.id}>
                {i > 0 && <ContextMenu.Separator className="menu-separator" />}
                {part.map((command) => (
                  <ContextMenu.Item
                    key={command.id}
                    className="menu-item menu-item-plain"
                    onClick={() => command.run(editor)}
                  >
                    {command.name}
                    {command.keys && <span>{written(command.keys)}</span>}
                  </ContextMenu.Item>
                ))}
              </ContextMenu.Group>
            ))}
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
