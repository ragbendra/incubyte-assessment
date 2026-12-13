import { useEffect, useId, useRef, type ReactNode } from 'react';
import { CloseIcon } from './icons';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** "drawer" is a right drawer from 768px and a bottom sheet below. "modal" is centred. */
  variant?: 'drawer' | 'modal';
  /** Forms turn this off so a stray click never wipes typed input. */
  dismissOnBackdrop?: boolean;
  /** While a request is pending, nothing can close the dialog. */
  locked?: boolean;
  children: ReactNode;
}

/** A native <dialog>. The parent owns `open`; focus goes back to whatever opened it. */
export function Dialog({
  open,
  onClose,
  title,
  variant = 'modal',
  dismissOnBackdrop = true,
  locked = false,
  children,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const pressedOn = useRef<EventTarget | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
      opener.current?.focus();
      opener.current = null;
    }
  }, [open]);

  // If the parent removes the dialog while it is open, still hand focus back.
  useEffect(
    () => () => {
      opener.current?.focus();
    },
    [],
  );

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-variant={variant}
      className="almanac-dialog"
      onCancel={(event) => {
        // Escape. React owns the open state, so the browser must not close it on its own.
        event.preventDefault();
        if (!locked) onClose();
      }}
      onMouseDown={(event) => {
        pressedOn.current = event.target;
      }}
      onClick={(event) => {
        const startedOnBackdrop = pressedOn.current === null || pressedOn.current === event.currentTarget;
        pressedOn.current = null;
        // A text selection that starts inside the panel and ends on the backdrop is not a backdrop click.
        if (event.target === event.currentTarget && startedOnBackdrop && dismissOnBackdrop && !locked) onClose();
      }}
    >
      <div className="almanac-dialog-panel bg-surface border-line flex flex-col overflow-y-auto">
        <header className="border-line flex items-center justify-between gap-base border-b px-xl py-base">
          <h2 id={titleId} className="font-headline text-title-md text-ink">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            disabled={locked}
            onClick={onClose}
            className="bg-surface text-ink border-muted hover:bg-paper inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded border disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CloseIcon size={20} />
          </button>
        </header>
        <div className="flex-1 p-xl">{children}</div>
      </div>
    </dialog>
  );
}
