import type { FormEvent, ReactNode } from 'react';
import { useLive } from '../live/store';

interface Props {
  label: string;
  hint: string;
  button: string;
  longest: number;
  text: string;
  isBusy: boolean;
  /** Why the last one was refused. */
  problem?: string | null;
  onWrite(text: string): void;
  onSend(): void;
  /** Another button, before the one that sends. */
  children?: ReactNode;
}

/** One line to write in, and a button to send it. Without a network, what is in it stays there. */
export function WriteBox(props: Props) {
  const { label, hint, button, longest, text, isBusy, problem, onWrite, onSend, children } = props;
  const isOffline = useLive((state) => state.isOffline);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!isOffline) onSend();
  }

  return (
    <form className="write" onSubmit={submit}>
      <p className="problem" role="alert">
        {isOffline ? "You're offline." : problem}
      </p>
      <input
        readOnly={isOffline}
        value={text}
        onChange={(event) => onWrite(event.target.value)}
        maxLength={longest}
        autoComplete="off"
        enterKeyHint="send"
        aria-label={label}
        placeholder={hint}
      />
      {children}
      <button className="primary" aria-disabled={isBusy || isOffline}>
        {button}
      </button>
    </form>
  );
}
