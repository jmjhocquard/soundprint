import { Menu } from '@base-ui/react/menu';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CursorIcon } from '@phosphor-icons/react/dist/csr/Cursor';
import { HandIcon } from '@phosphor-icons/react/dist/csr/Hand';
import { ImageIcon } from '@phosphor-icons/react/dist/csr/Image';
import { ShapesIcon } from '@phosphor-icons/react/dist/csr/Shapes';
import { TextTIcon } from '@phosphor-icons/react/dist/csr/TextT';
import { WaveformIcon } from '@phosphor-icons/react/dist/csr/Waveform';
import type { ReactNode } from 'react';
import { Button } from '../studio/controls.tsx';
import type { Tool } from './hand.ts';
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

interface ToolbarProps {
  tool: Tool;
  onTool(tool: Tool): void;
  onPicture(): void;
  onTexture(): void;
}

/** What the pointer does on the sheet. */
export function Toolbar({ tool, onTool, onPicture, onTexture }: ToolbarProps) {
  const shape = SHAPES.find(({ id }) => id === tool);
  return (
    <div className="tools" role="toolbar" aria-label="Tools">
      {TOOLS.map(({ id, name, icon }) => (
        <Button
          key={id}
          bare
          label={label(id, name)}
          icon={icon}
          pressed={tool === id}
          onClick={() => onTool(id)}
        />
      ))}
      <Button bare label="Picture" icon={<ImageIcon size={18} />} onClick={onPicture} />
      <Menu.Root>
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
            <Menu.Popup className="popup menu menu-narrow">
              {SHAPES.map(({ id, name }) => (
                <Menu.Item
                  key={id}
                  className="menu-item menu-item-plain"
                  onClick={() => onTool(id)}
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
