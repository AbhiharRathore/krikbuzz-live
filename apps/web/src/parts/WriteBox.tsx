import type { FormEvent } from 'react';

interface Props {
  label: string;
  hint: string;
  button: string;
  longest: number;
  text: string;
  isBusy: boolean;
  onWrite(text: string): void;
  onSend(): void;
}

/** One line to write in, and a button to send it. */
export function WriteBox(props: Props) {
  const { label, hint, button, longest, text, isBusy, onWrite, onSend } = props;

  function submit(event: FormEvent) {
    event.preventDefault();
    onSend();
  }

  return (
    <form className="write" onSubmit={submit}>
      <input
        value={text}
        onChange={(event) => onWrite(event.target.value)}
        maxLength={longest}
        autoComplete="off"
        enterKeyHint="send"
        aria-label={label}
        placeholder={hint}
      />
      <button className="primary" aria-disabled={isBusy}>
        {button}
      </button>
    </form>
  );
}
