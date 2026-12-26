import { Popover } from '@base-ui/react/popover';
import { CaretLeftIcon } from '@phosphor-icons/react/dist/csr/CaretLeft';
import type { ReactNode } from 'react';

interface PopupTopProps {
  title: string;
  /** Whether it lies in the place of the settings, and so needs a way back to them. */
  back: boolean;
  children?: ReactNode;
}

/** The first row of a popup of the settings. */
export function PopupTop({ title, back, children }: PopupTopProps) {
  return (
    <div className="popup-top">
      {back && (
        <Popover.Close className="button button-bare" aria-label="Back to the settings">
          <CaretLeftIcon size={18} />
        </Popover.Close>
      )}
      <Popover.Title className="popup-title">{title}</Popover.Title>
      {children}
    </div>
  );
}
