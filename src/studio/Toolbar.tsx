import { Menu } from '@base-ui/react/menu';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CursorIcon } from '@phosphor-icons/react/dist/csr/Cursor';
import { HandIcon } from '@phosphor-icons/react/dist/csr/Hand';
import { ImageIcon } from '@phosphor-icons/react/dist/csr/Image';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { ShapesIcon } from '@phosphor-icons/react/dist/csr/Shapes';
import { TextTIcon } from '@phosphor-icons/react/dist/csr/TextT';
import { WaveformIcon } from '@phosphor-icons/react/dist/csr/Waveform';
import { type ReactNode, useRef } from 'react';
import { Button } from './controls.tsx';
import type { Drawable, Tool } from './hand.ts';
import { TOOL_KEYS } from './keys.ts';
import { Item } from './MenuItem.tsx';
import { BESIDE } from './shell.ts';
import { useMedia } from './useMedia.ts';

const TOOLS: readonly { id: Tool; name: string; icon: ReactNode }[] = [
  { id: 'select', name: 'Select', icon: <CursorIcon size={18} /> },
  { id: 'pan', name: 'Move the view', icon: <HandIcon size={18} /> },
  { id: 'text', name: 'Text', icon: <TextTIcon size={18} /> },
  { id: 'art', name: 'Artwork', icon: <WaveformIcon size={18} /> },
];
const SHAPES = [
  { id: 'rect', name: 'Rectangle' },
  { id: 'ellipse', name: 'Ellipse' },
  { id: 'line', name: 'Line' },
  { id: 'polygon', name: 'Polygon' },
  { id: 'star', name: 'Star' },
  { id: 'arc', name: 'Arc' },
] as const satisfies readonly { id: Tool; name: string }[];

const keyOf = (tool: Tool) => Object.entries(TOOL_KEYS).find(([, id]) => id === tool)?.[0];
const label = (id: Tool, name: string) => {
  const key = keyOf(id);
  return key ? `${name} (${key.toUpperCase()})` : name;
};

export const draws = (tool: Tool): tool is Drawable => tool !== 'select' && tool !== 'pan';

interface AddMenuProps {
  onAdd(tool: Drawable): void;
  onPicture(): void;
  onTexture(): void;
}

const THINGS = [
  { id: 'text', name: 'Text' },
  { id: 'art', name: 'Artwork' },
  ...SHAPES,
] as const satisfies readonly { id: Drawable; name: string }[];

/** On a phone there is no room for tools, so whatever is new comes to the middle of the sheet. */
export function AddMenu({ onAdd, onPicture, onTexture }: AddMenuProps) {
  const beside = useMedia(BESIDE);
  return (
    <Menu.Root>
      <Menu.Trigger className="dock-add">
        <PlusIcon size={20} />
        Add
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner
          className="popup-positioner"
          side={beside ? 'left' : 'top'}
          sideOffset={6}
          align="end"
        >
          <Menu.Popup className="popup menu menu-narrow menu-add">
            {THINGS.map(({ id, name }) => (
              <Item key={id} name={name} onClick={() => onAdd(id)} />
            ))}
            <Menu.Separator className="menu-separator" />
            <Item name="Picture" onClick={onPicture} />
            <Item name="Texture" onClick={onTexture} />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

interface ToolbarProps {
  tool: Tool;
  onTool(tool: Tool): void;
  /** A tool was chosen without a pointer, so there is nothing to draw with: it adds one at once. */
  onAdd(tool: Drawable): void;
  onPicture(): void;
  onTexture(): void;
  /** One above the other, at the edge of a wide window. */
  upright: boolean;
}

/** What the pointer does on the sheet. */
export function Toolbar(props: ToolbarProps) {
  const { tool, onTool, onAdd, onPicture, onTexture, upright } = props;
  const shape = SHAPES.find(({ id }) => id === tool);
  /** Whether a pointer moved over the menu since the last key. Its clicks can look like those of a key. */
  const pointed = useRef(false);
  const added = useRef(false);
  const pick = (id: Tool, { detail }: { detail: number }) => {
    added.current = draws(id) && detail === 0 && !pointed.current;
    if (added.current) onAdd(id as Drawable);
    else onTool(id);
  };
  const point = () => {
    pointed.current = true;
  };
  return (
    <div
      className="tools"
      role="toolbar"
      aria-label="Tools"
      aria-orientation={upright ? 'vertical' : 'horizontal'}
    >
      {TOOLS.map(({ id, name, icon }) => (
        <Button
          key={id}
          bare
          label={label(id, name)}
          icon={icon}
          pressed={tool === id}
          onClick={(event) => {
            pointed.current = false;
            pick(id, event);
          }}
        />
      ))}
      <Button bare label="Picture" icon={<ImageIcon size={18} />} onClick={onPicture} />
      <Menu.Root
        onOpenChange={(open) => {
          // Not when it closes: where the focus goes depends on what was chosen.
          if (open) [pointed.current, added.current] = [false, false];
        }}
      >
        <Menu.Trigger
          className="button tools-shape"
          aria-label={shape ? `Shapes: ${shape.name}` : 'Shapes and textures'}
          data-on={shape !== undefined || undefined}
        >
          <ShapesIcon size={18} />
          <CaretDownIcon size={10} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner
            className="popup-positioner"
            side={upright ? 'right' : 'bottom'}
            sideOffset={6}
            align="start"
          >
            <Menu.Popup
              className="popup menu menu-narrow"
              onPointerMove={point}
              onPointerDown={point}
              onKeyDownCapture={() => {
                pointed.current = false;
              }}
              // What was added has the keyboard, so that the arrow keys move it.
              finalFocus={() =>
                added.current ? document.querySelector<HTMLElement>('.desk-stage') : true
              }
            >
              {SHAPES.map(({ id, name }) => (
                <Menu.Item
                  key={id}
                  className="menu-item menu-item-plain"
                  onClick={(event) => pick(id, event)}
                >
                  {name}
                  <span>{keyOf(id)?.toUpperCase()}</span>
                </Menu.Item>
              ))}
              <Menu.Separator className="menu-separator" />
              <Menu.Item className="menu-item menu-item-plain" onClick={onTexture}>
                Texture
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </div>
  );
}
