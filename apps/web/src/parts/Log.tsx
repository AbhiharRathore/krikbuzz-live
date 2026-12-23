import { type ReactNode, useEffect, useRef } from 'react';

interface Props {
  label: string;
  /** Changes whenever this visitor adds something. */
  newestOfMine: number | undefined;
  children: ReactNode;
}

/** Speech bubbles. The newest one is at the end, and the list starts there. */
export function Log({ label, newestOfMine, children }: Props) {
  const log = useRef<HTMLDivElement>(null);
  // Somebody who reads older ones stays there, until they add one of their own.
  useEffect(() => {
    log.current!.scrollTop = 0; // the end, because the list is turned around
  }, [newestOfMine]);
  return (
    <div ref={log} className="log" role="log" aria-label={label}>
      {children}
    </div>
  );
}
