import { type FormEvent, useState } from 'react';
import { type LoginForm, reasonFor } from '../live/api';
import { fan, useFan } from '../live/fan';
import { Sheet } from './Sheet';

/** Only for guessing, chatting and asking. Watching never needs an account. */
export function Login() {
  const isOpen = useFan((state) => state.isLoginOpen);
  const [isNew, setIsNew] = useState(true);
  return (
    <Sheet title={isNew ? 'Join in' : 'Log in'} isOpen={isOpen} onClose={fan.closeLogin}>
      {isNew && <AsGuest />}
      <Form key={String(isNew)} isNew={isNew} />
      <button type="button" className="link" onClick={() => setIsNew(!isNew)}>
        {isNew ? 'I already have an account' : 'I am new here'}
      </button>
    </Sheet>
  );
}

/** One tap, for somebody who only wants to try it. */
function AsGuest() {
  const [problem, setProblem] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function enter() {
    setIsBusy(true);
    setProblem(null);
    try {
      await fan.enterAsGuest();
    } catch (err) {
      setProblem(reasonFor(err));
      setIsBusy(false);
    }
  }

  return (
    <div className="as-guest">
      <button type="button" className="primary" disabled={isBusy} onClick={() => void enter()}>
        {isBusy ? 'One moment…' : 'Play as a guest'}
      </button>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <p className="muted">Or sign up, to keep your points on any device.</p>
    </div>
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
      setProblem(reasonFor(err));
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
      <button className={isNew ? 'outlined' : 'primary'} disabled={isBusy}>
        {isBusy ? 'One moment…' : isNew ? 'Sign up' : 'Log in'}
      </button>
    </form>
  );
}
