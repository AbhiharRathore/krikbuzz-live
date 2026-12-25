import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as server from '../src/live/api';
import { ApiError, type Session } from '../src/live/api';
import { createAsk } from '../src/live/ask';
import { createFan } from '../src/live/fan';

const ASHA: Session = { token: 'asha', user: { id: 3, name: 'Asha' } };
const FORM = { email: 'a@example.com', password: 'secret' };
const answerTo = (question: string) => ({ answer: `Answer to: ${question}`, sources: [4, 7] });
const api = { askMatch: vi.fn(async (_token: string, question: string) => answerTo(question)) };
beforeEach(() => void vi.clearAllMocks());
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function open(session: Session | null = ASHA) {
  const fan = createFan({
    api: { ...server, logIn: async () => ASHA, fetchGuesses: async () => [] },
    memory: { load: () => session, save: () => {} },
  });
  return { fan, ...createAsk({ api, fan }) };
}

describe('asking about the match', () => {
  it('shows the question at once, and the answer with its balls later', async () => {
    const { ask, write, getState } = open();
    write('  Who is the top scorer? ');
    const done = ask();
    const question = 'Who is the top scorer?';
    expect(getState()).toEqual({ draft: '', asked: [{ question, answer: null, sources: [] }] });
    await done;
    expect(api.askMatch.mock.calls).toEqual([['asha', question]]);
    expect(getState().asked).toEqual([{ question, ...answerTo(question) }]);
  });

  it('asks an example without touching what is in the box', async () => {
    const { ask, write, getState } = open();
    write('How many');
    await ask('How many sixes?');
    expect(api.askMatch).toHaveBeenCalledWith('asha', 'How many sixes?');
    expect(getState().draft).toBe('How many');
  });

  it('asks one thing at a time, and never nothing', async () => {
    const { ask, write, getState } = open();
    write('   ');
    await ask();
    write('and then?');
    await Promise.all([ask('One?'), ask('Two?'), ask()]);
    expect(api.askMatch.mock.calls).toEqual([['asha', 'One?']]);
    expect(getState().draft).toBe('and then?');
  });

  it('says why there is no answer, and never makes one up', async () => {
    const { ask, getState } = open();
    api.askMatch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await ask('Who wins?');
    api.askMatch.mockRejectedValueOnce(new ApiError('rate_limited', 19_400));
    await ask('Who wins?');
    const question = 'Who wins?';
    expect(getState().asked).toEqual([
      { question, answer: "That didn't work. Please try again.", sources: [] },
      { question, answer: 'Slow down. Try again in 20 seconds.', sources: [] },
    ]);
  });
});

describe('asking without a login', () => {
  it('goes on by itself after the login', async () => {
    const { ask, fan, write, getState } = open(null);
    write('Who is out?');
    const done = ask();
    expect(fan.getState().isLoginOpen).toBe(true);
    expect(getState()).toEqual({ draft: 'Who is out?', asked: [] });
    await fan.enter(FORM);
    await done;
    expect(getState()).toMatchObject({ draft: '', asked: [answerTo('Who is out?')] });
  });

  it('keeps the question in the box if the visitor closes the login', async () => {
    const { ask, fan, write, getState } = open(null);
    write('Who is out?');
    const done = ask();
    fan.closeLogin();
    await done;
    expect(getState()).toEqual({ draft: 'Who is out?', asked: [] });
    expect(api.askMatch).not.toHaveBeenCalled();
  });

  it('puts the question back if the login is too old and the visitor closes the new one', async () => {
    const { ask, fan, write, getState } = open({ ...ASHA, token: 'old' });
    write('Who is out?');
    api.askMatch.mockRejectedValueOnce(new ApiError('unauthorized'));
    const done = ask();
    await settle();
    fan.closeLogin();
    await done;
    expect(getState()).toEqual({ draft: 'Who is out?', asked: [] });
  });

  it('logs in again when the login is too old, and shows the question only once', async () => {
    const { ask, fan, getState } = open({ ...ASHA, token: 'old' });
    await ask('First?');
    api.askMatch.mockRejectedValueOnce(new ApiError('unauthorized'));
    const done = ask('Who is out?');
    await settle();
    expect(fan.getState()).toMatchObject({ session: null, isLoginOpen: true });
    await fan.enter(FORM);
    await done;
    expect(api.askMatch.mock.lastCall).toEqual(['asha', 'Who is out?']);
    expect(getState().asked.map(({ answer }) => answer)).toEqual([
      'Answer to: First?',
      'Answer to: Who is out?',
    ]);
  });
});
