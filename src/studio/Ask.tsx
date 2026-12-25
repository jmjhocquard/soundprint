import { AlertDialog } from '@base-ui/react/alert-dialog';
import { type ReactNode, useRef } from 'react';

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
export function Ask({ open, title, children, ways, onStay }: AskProps) {
  const row = useRef<HTMLDivElement>(null);
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && onStay()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="shade shade-ask" />
        <AlertDialog.Popup
          className="ask"
          // A key that is still held down must not answer with a loss.
          initialFocus={() => row.current?.querySelector<HTMLElement>('button:last-child')}
        >
          <AlertDialog.Title className="ask-title">{title}</AlertDialog.Title>
          <AlertDialog.Description>{children}</AlertDialog.Description>
          <div className="ask-ways" ref={row}>
            {ways}
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
