import { type FormEvent, useEffect, useRef } from 'react';
import { chat, useChat } from '../live/chat';
import { useFan } from '../live/fan';

const LONGEST = 280;

export function Chat() {
  useEffect(() => chat.watch(), []);
  return (
    <>
      <Messages />
      <Write />
    </>
  );
}

function Messages() {
  const messages = useChat((state) => state.messages);
  const me = useFan((state) => state.session?.user.id);
  const newestOfMine = messages?.filter(({ user }) => user.id === me).at(-1)?.id;
  const log = useRef<HTMLDivElement>(null);
  // Somebody who reads older messages stays there, until they write one of their own.
  useEffect(() => {
    log.current!.scrollTop = 0; // the end, because the list is turned around
  }, [newestOfMine]);

  return (
    <div ref={log} className="log" role="log" aria-label="Messages">
      {messages?.length ? (
        <ol>
          {messages.map(({ id, user, text }) => (
            <li key={id} className={user.id === me ? 'me' : undefined}>
              <b className={user.id === me ? 'unseen' : undefined}>
                {user.id === me ? 'You' : user.name}
              </b>
              <span dir="auto">{text}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">
          {messages ? 'Nobody has spoken yet. Start it.' : 'Loading messages…'}
        </p>
      )}
    </div>
  );
}

function Write() {
  const draft = useChat((state) => state.draft);
  const problem = useChat((state) => state.problem);
  const isSending = useChat((state) => state.isSending);

  function submit(event: FormEvent) {
    event.preventDefault();
    void chat.send();
  }

  return (
    <form className="write" onSubmit={submit}>
      <p className="problem" role="alert">
        {problem}
      </p>
      <input
        value={draft}
        onChange={(event) => chat.write(event.target.value)}
        maxLength={LONGEST}
        autoComplete="off"
        enterKeyHint="send"
        aria-label="Message to the fans"
        placeholder="Say something to the fans"
      />
      <button className="primary" aria-disabled={isSending}>
        Send
      </button>
    </form>
  );
}
