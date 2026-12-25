import { type ReactNode, useState } from 'react';
import { reasonFor } from '../live/api';
import { Sheet } from './Sheet';

interface Props<T> {
  /** The words on the link. Without them there is no link, but an open pop-up stays open. */
  label: string | undefined;
  className?: string;
  title(found: T | null): string;
  load(): Promise<T>;
  children(found: T): ReactNode;
}

/** A link that asks the server for something, and shows it in a pop-up. */
export function Reveal<T>({ label, className = '', title, load, children }: Props<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [found, setFound] = useState<T | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  function open() {
    setFound(null);
    setProblem(null);
    setIsOpen(true);
    load().then(setFound, (err: unknown) => setProblem(reasonFor(err)));
  }

  return (
    <>
      {label && (
        <button type="button" className={`link ${className}`} onClick={open}>
          {label}
        </button>
      )}
      <Sheet title={title(found)} isOpen={isOpen} onClose={() => setIsOpen(false)}>
        {found ? children(found) : <p role="status">{problem ?? 'One moment…'}</p>}
      </Sheet>
    </>
  );
}
