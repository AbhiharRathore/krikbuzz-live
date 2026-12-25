import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as server from '../src/live/api';
import { ApiError, type Session } from '../src/live/api';
import { createAsk } from '../src/live/ask';
import { createFan } from '../src/live/fan';

const ASHA: Session = { token: 'asha', user: { id: 3, name: 'Asha' } };
const FORM = { email: 'a@example.com', password: 'secret' };
const answerTo = (question: string) => ({ answer: `Answer to: ${question}`, sources: [4, 7] });
const api = { askMatch: vi.fn(async (_token: string, question: string) => answerTo(question)) };
const voice = {
  listen: vi.fn<(onText: (text: string) => void) => void>(),
  read: vi.fn(),
  stop: vi.fn(),
};
beforeEach(() => void vi.clearAllMocks());
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function open(session: Session | null = ASHA) {
  const fan = createFan({
    api: { ...server, logIn: async () => ASHA, fetchGuesses: async () => [] },
    memory: { load: () => session, save: () => {} },
  });
  const questions = createAsk({ api, fan, voice });
  return { fan, ...questions, leave: questions.watch() };
}
/** Plays somebody who says this into the microphone. */
function say(ask: ReturnType<typeof open>, text: string) {
  ask.dictate();
  voice.listen.mock.lastCall![0](text);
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

describe('asking by voice', () => {
  it('puts the words into the box, and sends nothing before the fan does', async () => {
    const page = open();
    say(page, 'who is the best');
    say(page, 'who is the best bowler');
    expect(page.getState()).toEqual({ draft: 'who is the best bowler', asked: [] });
    expect(api.askMatch).not.toHaveBeenCalled();
    await page.ask();
    expect(api.askMatch).toHaveBeenCalledWith('asha', 'who is the best bowler');
    expect(voice.read.mock.calls).toEqual([['Answer to: who is the best bowler']]);
  });

  it('also reads the answer if the fan has corrected a word', async () => {
    const page = open();
    say(page, 'how many runs has Kelly');
    page.write('how many runs has Kale');
    await page.ask();
    expect(voice.read).toHaveBeenCalledWith('Answer to: how many runs has Kale');
  });

  it('never reads an answer to a question that was typed, or to an example', async () => {
    const page = open();
    page.write('Who is out?');
    await page.ask();
    say(page, 'who is the best bowler');
    await page.ask('How many sixes?');
    expect(voice.read).not.toHaveBeenCalled();
    page.write(''); // deleted, and now typed
    page.write('Who is in?');
    await page.ask();
    expect(voice.read).not.toHaveBeenCalled();
    say(page, 'who is out');
    await page.ask();
    page.write('Who is next?');
    await page.ask();
    expect(voice.read).toHaveBeenCalledTimes(1);
  });

  it('reads the reason if there is no answer', async () => {
    const page = open();
    api.askMatch.mockRejectedValueOnce(new ApiError('rate_limited', 19_400));
    say(page, 'who wins');
    await page.ask();
    expect(voice.read).toHaveBeenCalledWith('Slow down. Try again in 20 seconds.');
  });

  it('is still by voice after a login, also after one that was too old', async () => {
    const page = open({ ...ASHA, token: 'old' });
    api.askMatch.mockRejectedValueOnce(new ApiError('unauthorized'));
    say(page, 'who is out');
    const done = page.ask();
    await settle();
    await page.fan.enter(FORM);
    await done;
    expect(voice.read.mock.calls).toEqual([['Answer to: who is out']]);
  });

  it('is not read to a fan who has gone to another page: there, nothing could stop it', async () => {
    const page = open();
    say(page, 'who is out');
    const done = page.ask();
    voice.stop.mockClear();
    page.leave();
    expect(voice.stop).toHaveBeenCalledTimes(1);
    await done;
    expect(page.getState().asked).toMatchObject([answerTo('who is out')]);
    expect(voice.read).not.toHaveBeenCalled();
  });

  it('fits into the box', () => {
    const page = open();
    say(page, 'and then '.repeat(40));
    expect(page.getState().draft).toHaveLength(200);
  });

  it('is quiet as soon as the fan types or asks', async () => {
    const page = open();
    page.write('W');
    expect(voice.stop).toHaveBeenCalledTimes(1);
    await page.ask('How many sixes?');
    expect(voice.stop).toHaveBeenCalledTimes(2);
  });
});
