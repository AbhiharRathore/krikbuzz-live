import type { ChatMessage } from '@krikbuzz/shared/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { range } from '../../server/test/balls';
import * as server from '../src/live/api';
import { ApiError, type Session } from '../src/live/api';
import { createChat } from '../src/live/chat';
import { createFan } from '../src/live/fan';
import type { News } from '../src/live/socket';

const ASHA: Session = { token: 'asha', user: { id: 3, name: 'Asha' } };
const FORM = { email: 'a@example.com', password: 'secret' };
const message = (id: number, text = `message ${id}`): ChatMessage => ({
  ...{ id, text, user: { id: 9, name: 'Dev' }, createdAt: id },
});
const ids = (messages: ChatMessage[] | null) => messages?.map(({ id }) => id);

/** What GET /chat answers. */
let onServer: ChatMessage[];
const api = {
  fetchMessages: vi.fn(async () => onServer),
  sendMessage: vi.fn(async (_token: string, text: string) => message(50, text)),
};
beforeEach(() => {
  onServer = [message(1), message(2)];
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function open(session: Session | null = ASHA) {
  const fan = createFan({
    api: { ...server, logIn: async () => ASHA, fetchGuesses: async () => [] },
    memory: { load: () => session, save: () => {} },
  });
  const chat = createChat({ api, fan });
  const hear = (id: number) => chat.onNews({ type: 'chat', message: message(id) });
  const connect = () => chat.onNews({ type: 'hello' } as News);
  /** Types it and presses Send. */
  const say = (text: string) => {
    chat.write(text);
    return chat.send();
  };
  return { chat, fan, hear, connect, say, state: chat.getState };
}

describe('the messages', () => {
  it('are asked for when somebody opens the chat', async () => {
    const { chat, state } = open();
    expect(state().messages).toBeNull();
    expect(api.fetchMessages).not.toHaveBeenCalled();
    chat.watch();
    await settle();
    expect(ids(state().messages)).toEqual([1, 2]);
  });

  it('are in the right order and never twice, whichever way they come', async () => {
    const { chat, hear, state } = open();
    chat.watch();
    hear(4); // while the answer is on its way
    hear(3);
    onServer = [message(1), message(2), message(3)];
    await settle();
    expect(ids(state().messages)).toEqual([1, 2, 3, 4]);
    hear(4);
    expect(ids(state().messages)).toEqual([1, 2, 3, 4]);
  });

  it('are asked for again after a lost connection, while somebody looks', async () => {
    const { chat, connect, state } = open();
    connect();
    expect(api.fetchMessages).toHaveBeenCalledTimes(0);
    const stop = chat.watch();
    await settle();
    onServer = [message(2), message(3)];
    connect();
    await settle();
    expect(ids(state().messages)).toEqual([1, 2, 3]);
    stop();
    connect();
    expect(api.fetchMessages).toHaveBeenCalledTimes(2);
  });

  it('are the newest 50, like on the server, so that none is missing in between', async () => {
    const { chat, hear, state } = open();
    onServer = range(1, 50).map((id) => message(id));
    chat.watch();
    await settle();
    hear(51);
    expect(ids(state().messages)).toEqual(range(2, 51));
  });

  it('stay if the server does not answer', async () => {
    const { chat, connect, state } = open();
    chat.watch();
    await settle();
    api.fetchMessages.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    connect();
    await settle();
    expect(ids(state().messages)).toEqual([1, 2]);
  });
});

describe('sending a message', () => {
  it('shows it and empties the box', async () => {
    const { hear, say, state } = open();
    await say('  What a shot! ');
    expect(api.sendMessage).toHaveBeenCalledWith('asha', 'What a shot!');
    expect(state()).toMatchObject({ draft: '', problem: null, isSending: false });
    expect(state().messages).toEqual([message(50, 'What a shot!')]);
    hear(50); // it also comes to everybody
    expect(ids(state().messages)).toEqual([50]);
  });

  it('does nothing without any text', async () => {
    await open().say('   ');
    expect(api.sendMessage).not.toHaveBeenCalled();
  });

  it('sends it once if Enter is pressed twice', async () => {
    const { chat, say } = open();
    await Promise.all([say('hello'), chat.send()]);
    expect(api.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('keeps what the fan has typed in the meantime', async () => {
    const { chat, say, state } = open();
    const done = say('hello');
    chat.write('hello and');
    await done;
    expect(state().draft).toBe('hello and');
  });

  it.each([
    ['message_blocked', /friendly/],
    ['invalid_request', /nothing to read/],
    ['failed', /try again/i],
  ])('keeps a refused one in the box, and says why: %s', async (code, reason) => {
    const { say, state } = open();
    api.sendMessage.mockRejectedValueOnce(new ApiError(code));
    await say('hello');
    expect(state()).toMatchObject({ draft: 'hello', messages: null, isSending: false });
    expect(state().problem).toMatch(reason);
    await say('hello again');
    expect(state()).toMatchObject({ draft: '', problem: null });
  });

  it('says how long to wait, until the time is over', async () => {
    vi.useFakeTimers();
    const { say, state } = open();
    api.sendMessage.mockRejectedValueOnce(new ApiError('rate_limited', 3200));
    await say('hello');
    expect(state()).toMatchObject({
      draft: 'hello',
      problem: 'Slow down. Try again in 4 seconds.',
    });
    vi.advanceTimersByTime(3199);
    expect(state().problem).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(state().problem).toBeNull();
  });

  it('does not take away a newer sentence when the time is over', async () => {
    vi.useFakeTimers();
    const { say, state } = open();
    api.sendMessage.mockRejectedValueOnce(new ApiError('rate_limited', 1000));
    await say('hello');
    api.sendMessage.mockRejectedValueOnce(new ApiError('message_blocked'));
    await say('you idiot');
    vi.advanceTimersByTime(1000);
    expect(state().problem).toMatch(/friendly/);
  });
});

describe('sending a message without a login', () => {
  it('sends it after the login, without another tap', async () => {
    const { fan, say, state } = open(null);
    const done = say('hello');
    await settle();
    expect(fan.getState().isLoginOpen).toBe(true);
    expect(state()).toMatchObject({ draft: 'hello', isSending: false });
    expect(api.sendMessage).not.toHaveBeenCalled();
    await fan.enter(FORM);
    await done;
    expect(api.sendMessage).toHaveBeenCalledWith('asha', 'hello');
    expect(state().draft).toBe('');
  });

  it('keeps the text in the box if the visitor closes the login', async () => {
    const { fan, say, state } = open(null);
    const done = say('hello');
    fan.closeLogin();
    await done;
    expect(state()).toMatchObject({ draft: 'hello', problem: null });
    expect(api.sendMessage).not.toHaveBeenCalled();
  });

  it('asks for a new login if the old one has expired, and then sends it', async () => {
    const { fan, say, state } = open();
    api.sendMessage.mockRejectedValueOnce(new ApiError('unauthorized'));
    const done = say('hello');
    await settle();
    expect(fan.getState()).toMatchObject({ session: null, isLoginOpen: true });
    await fan.enter(FORM);
    await done;
    expect(api.sendMessage).toHaveBeenCalledTimes(2);
    expect(state()).toMatchObject({ draft: '', problem: null });
  });
});
