import type { ChatMessage } from '@krikbuzz/shared/types';
import * as server from './api';
import { ApiError, codeOf, sentenceFor } from './api';
import { count } from './describe';
import { type Fan, fan } from './fan';
import type { News } from './socket';
import { createState, useStore } from './state';

/** As many as GET /chat has. With more, some could be missing in the middle after a while away. */
const KEEP = 50;

interface ChatState {
  /** The oldest first. Null until there are any to show. */
  messages: ChatMessage[] | null;
  /** What is in the box. It stays there until the server has taken it. */
  draft: string;
  /** Why the last message was refused. */
  problem: string | null;
  isSending: boolean;
}

interface ChatOptions {
  api: Pick<typeof server, 'fetchMessages' | 'sendMessage'>;
  fan: Pick<Fan, 'getState' | 'login' | 'logOut'>;
}

export function createChat({ api, fan }: ChatOptions) {
  const { getState, update, subscribe } = createState<ChatState>({
    ...{ messages: null, draft: '', problem: null, isSending: false },
  });
  let isWatched = false;

  /** My own message comes twice: as the answer, and with the news for everybody. */
  function add(more: ChatMessage[]): void {
    const all = [...(getState().messages ?? []), ...more];
    const byId = new Map(all.map((message) => [message.id, message]));
    update({ messages: [...byId.values()].sort((a, b) => a.id - b.id).slice(-KEEP) });
  }

  async function load(): Promise<void> {
    if (!isWatched) return;
    const messages = await api.fetchMessages().catch(() => null);
    if (messages) add(messages);
  }

  /** Sends what is in the box. Without a login, that comes first, and then the message goes on. */
  async function send(): Promise<void> {
    const text = getState().draft.trim();
    if (!text || getState().isSending) return;
    const session = fan.getState().session ?? (await fan.login());
    if (!session) return;
    update({ isSending: true, problem: null });
    try {
      add([await api.sendMessage(session.token, text)]);
      const { draft } = getState(); // the fan may have typed on in the meantime
      update({ isSending: false, draft: draft.trim() === text ? '' : draft });
    } catch (err) {
      const problem = problemText(err);
      update({ isSending: false, problem });
      if (codeOf(err) === 'unauthorized') {
        fan.logOut();
        return send();
      }
      const wait = err instanceof ApiError ? err.retryAfterMs : 0;
      const forget = () => getState().problem === problem && update({ problem: null });
      if (wait) setTimeout(forget, wait);
    }
  }

  return {
    ...{ getState, subscribe, send },
    write: (draft: string) => update({ draft }),
    onNews(news: News): void {
      if (news.type === 'chat') add([news.message]);
      // A new connection. What was said in the meantime is not sent again, so ask for it.
      if (news.type === 'hello') void load();
    },
    /** Keeps the messages complete until the function it returns is called. */
    watch() {
      isWatched = true;
      void load();
      return () => void (isWatched = false);
    },
  };
}

function problemText(err: unknown): string {
  const code = codeOf(err);
  if (code === 'message_blocked') return 'Not sent. Please keep it friendly.';
  if (code === 'invalid_request') return 'Not sent. There is nothing to read in it.';
  if (err instanceof ApiError && err.retryAfterMs) {
    const wait = count(Math.ceil(err.retryAfterMs / 1000), 'second');
    return `Slow down. You can send again in ${wait}.`;
  }
  return sentenceFor(code);
}

export const chat = createChat({ api: server, fan });
export const useChat = <T>(pick: (state: ChatState) => T): T => useStore(chat, pick);
