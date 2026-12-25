import { Menu } from '@base-ui/react/menu';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CursorIcon } from '@phosphor-icons/react/dist/csr/Cursor';
import { HandIcon } from '@phosphor-icons/react/dist/csr/Hand';
import { ImageIcon } from '@phosphor-icons/react/dist/csr/Image';
import { ShapesIcon } from '@phosphor-icons/react/dist/csr/Shapes';
import { TextTIcon } from '@phosphor-icons/react/dist/csr/TextT';
import { WaveformIcon } from '@phosphor-icons/react/dist/csr/Waveform';
import { type ReactNode, useRef } from 'react';
import { Button } from './controls.tsx';
import type { Drawable, Tool } from './hand.ts';
import { TOOL_KEYS } from './keys.ts';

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

interface ToolbarProps {
  tool: Tool;
  onTool(tool: Tool): void;
  /** A tool was chosen without a pointer, so there is nothing to draw with: it adds one at once. */
  onAdd(tool: Drawable): void;
  onPicture(): void;
  onTexture(): void;
}

/** What the pointer does on the sheet. */
export function Toolbar({ tool, onTool, onAdd, onPicture, onTexture }: ToolbarProps) {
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
    <div className="tools" role="toolbar" aria-label="Tools">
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
          <Menu.Positioner className="popup-positioner" sideOffset={6} align="start">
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
