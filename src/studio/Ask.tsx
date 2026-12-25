import { AlertDialog } from '@base-ui/react/alert-dialog';
import type { ReactNode } from 'react';

interface AskProps {
  open: boolean;
  title: string;
  /** What will happen. */
  children: ReactNode;
  /** The buttons. The last one changes nothing. */
  ways: ReactNode;
  onStay(): void;
}

/** A question that has to be answered before something is lost. */
export const Ask = ({ open, title, children, ways, onStay }: AskProps) => (
  <AlertDialog.Root open={open} onOpenChange={(next) => !next && onStay()}>
    <AlertDialog.Portal>
      <AlertDialog.Backdrop className="shade shade-ask" />
      <AlertDialog.Popup className="ask">
        <AlertDialog.Title className="ask-title">{title}</AlertDialog.Title>
        <AlertDialog.Description>{children}</AlertDialog.Description>
        <div className="ask-ways">{ways}</div>
      </AlertDialog.Popup>
    </AlertDialog.Portal>
  </AlertDialog.Root>
);
