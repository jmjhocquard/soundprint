import { Menu } from '@base-ui/react/menu';

interface ItemProps {
  name: string;
  disabled?: boolean;
  onClick(): void;
}

/** One line of a menu. */
export const Item = ({ name, disabled, onClick }: ItemProps) => (
  <Menu.Item className="menu-item menu-item-plain" disabled={disabled} onClick={onClick}>
    {name}
  </Menu.Item>
);
