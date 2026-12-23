import { type ReactNode, useEffect, useRef } from 'react';

interface Props {
  title: string;
  isOpen: boolean;
  onClose(): void;
  children: ReactNode;
}

/** A pop-up. The browser's own <dialog> keeps the focus inside, and closes with Escape. */
export function Sheet({ title, isOpen, onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const current = dialog.current!;
    if (!isOpen) return current.close();
    if (!current.open) current.showModal();
    current.querySelector('input')?.focus(); // not the button to close it
  }, [isOpen]);

  return (
    <dialog ref={dialog} onClose={onClose} aria-label={title}>
      {isOpen && (
        <>
          <div className="sheet-head">
            <h2>{title}</h2>
            <button type="button" className="link" onClick={onClose}>
              Close
            </button>
          </div>
          {children}
        </>
      )}
    </dialog>
  );
}
