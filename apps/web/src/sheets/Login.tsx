import { type FormEvent, useState } from 'react';
import { codeOf, type LoginForm, sentenceFor } from '../live/api';
import { fan, useFan } from '../live/fan';
import { Sheet } from './Sheet';

/** Only for guessing, chatting and asking. Watching never needs an account. */
export function Login() {
  const isOpen = useFan((state) => state.isLoginOpen);
  const [isNew, setIsNew] = useState(true);
  return (
    <Sheet title={isNew ? 'Sign up to join in' : 'Log in'} isOpen={isOpen} onClose={fan.closeLogin}>
      <Form key={String(isNew)} isNew={isNew} />
      <button type="button" className="link" onClick={() => setIsNew(!isNew)}>
        {isNew ? 'I already have an account' : 'I am new here'}
      </button>
    </Sheet>
  );
}

function Form({ isNew }: { isNew: boolean }) {
  const [problem, setProblem] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Without the name field this is a login.
    const form = Object.fromEntries(new FormData(event.currentTarget)) as unknown as LoginForm;
    setIsBusy(true);
    setProblem(null);
    try {
      await fan.enter(form);
    } catch (err) {
      setProblem(sentenceFor(codeOf(err)));
      setIsBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      {isNew && (
        <label>
          Your name, for the ranking and the chat
          <input name="name" required maxLength={50} autoComplete="nickname" />
        </label>
      )}
      <label>
        Email
        <input name="email" type="email" required autoComplete="email" />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          required
          minLength={isNew ? 6 : 1}
          autoComplete={isNew ? 'new-password' : 'current-password'}
        />
      </label>
      <p className="problem" role="alert">
        {problem}
      </p>
      <button className="primary" disabled={isBusy}>
        {isBusy ? 'One moment…' : isNew ? 'Sign up' : 'Log in'}
      </button>
    </form>
  );
}
