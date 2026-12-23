import { useEffect } from 'react';
import { chat, useChat } from '../live/chat';
import { useFan } from '../live/fan';
import { Log } from '../parts/Log';
import { WriteBox } from '../parts/WriteBox';

export function Chat() {
  useEffect(() => chat.watch(), []);
  const messages = useChat((state) => state.messages);
  const draft = useChat((state) => state.draft);
  const problem = useChat((state) => state.problem);
  const isSending = useChat((state) => state.isSending);
  const me = useFan((state) => state.session?.user.id);
  const mine = messages?.filter(({ user }) => user.id === me);

  return (
    <>
      <Log label="Messages" newestOfMine={mine?.at(-1)?.id}>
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
      </Log>
      <p className="problem" role="alert">
        {problem}
      </p>
      <WriteBox
        label="Message to the fans"
        hint="Say something to the fans"
        button="Send"
        longest={280}
        text={draft}
        isBusy={isSending}
        onWrite={chat.write}
        onSend={() => void chat.send()}
      />
    </>
  );
}
