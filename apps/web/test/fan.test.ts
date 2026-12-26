import { pointsFor } from '@krikbuzz/shared/buckets';
import type { Bucket, LeaderboardEntry, OverId, OverScored } from '@krikbuzz/shared/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { range } from '../../server/test/balls';
import { ApiError, type Session } from '../src/live/api';
import { createFan } from '../src/live/fan';
import type { Guess } from '../src/live/guess';

const ASHA: Session = { token: 'asha', user: { id: 3, name: 'Asha' } };
const DEV: Session = { token: 'dev', user: { id: 9, name: 'Dev' } };
const at = (over: number, innings: 1 | 2 = 1, cycle = 1): OverId => ({ cycle, innings, over });
const pending = (id: OverId, bucket: Bucket): Guess => ({
  ...{ ...id, bucket, status: 'pending', actualRuns: null, points: null },
});
const scored = (id: OverId, bucket: Bucket, actualRuns: number) =>
  ({ type: 'over_scored', ...id, bucket, actualRuns }) as OverScored;
const fans = (n: number): LeaderboardEntry[] =>
  range(1, n).map((rank) => ({ rank, userId: rank, name: `Fan ${rank}`, points: 100 - rank }));

/** What the server knows about this fan. */
let onServer: Guess[];
let saved: Session | null;
const api = {
  signUp: vi.fn(async () => ASHA),
  logIn: vi.fn(async () => ASHA),
  fetchGuesses: vi.fn(async () => onServer),
  sendGuess: vi.fn(async (_token: string, guess: Guess) => ({ ...guess })),
  fetchRanking: vi.fn(async () => fans(30)),
};
beforeEach(() => {
  onServer = [];
  saved = ASHA;
  vi.clearAllMocks();
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A page that is connected while over 15 is bowled, so over 16 (number 15) is open. */
async function open(session: Session | null = ASHA) {
  saved = session;
  const fan = createFan({
    api,
    memory: { load: () => saved, save: (next) => void (saved = next) },
  });
  const window = (id: OverId) => fan.onNews({ type: 'prediction_window', ...id, commit: '' });
  const connect = (id = at(15)) =>
    fan.onNews({ type: 'hello', predictionWindow: id } as Parameters<typeof fan.onNews>[0]);
  connect();
  await settle();
  return { fan, window, connect, state: fan.getState };
}

describe('a guess', () => {
  it('shows at once, and is sent for the open over', async () => {
    const { fan, state } = await open();
    const done = fan.guess('6-10');
    expect(state().guesses).toEqual([pending(at(15), '6-10')]);
    await done;
    expect(api.sendGuess).toHaveBeenCalledWith('asha', pending(at(15), '6-10'));
    expect(state().guesses).toEqual([pending(at(15), '6-10')]);
    expect(state().remark).toBeNull();
  });

  it('is undone if the over has just locked', async () => {
    const { fan, state } = await open();
    await fan.guess('0-5');
    fan.onNews({ type: 'prediction_window', ...at(16), commit: '' });
    api.sendGuess.mockRejectedValueOnce(new ApiError('over_locked'));
    await fan.guess('11+');
    expect(state().guesses).toEqual([pending(at(15), '0-5')]);
    expect(state().remark).toEqual({ over: at(16), code: 'over_locked' });
  });

  it('is undone without a network, and the message goes with the next try', async () => {
    const { fan, state } = await open();
    api.sendGuess.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await fan.guess('0-5');
    expect(state().guesses).toEqual([]);
    expect(state().remark?.code).toBe('failed');
    const again = fan.guess('0-5');
    expect(state().remark).toBeNull();
    await again;
  });

  it('shows the first guess if the fan has made one on another device', async () => {
    const { fan, state } = await open();
    onServer = [pending(at(15), '11+')];
    api.sendGuess.mockRejectedValueOnce(new ApiError('already_predicted'));
    await fan.guess('0-5');
    await settle();
    expect(state().guesses).toEqual([pending(at(15), '11+')]);
    expect(state().remark?.code).toBe('already_predicted');
  });

  it('counts for the over the server says, if a new match has just begun', async () => {
    const { fan, state } = await open();
    api.sendGuess.mockImplementationOnce(async (_token, guess) => ({ ...guess, cycle: 2 }));
    await fan.guess('0-5');
    expect(state().guesses).toEqual([pending(at(15, 1, 2), '0-5')]);
  });

  it('is not shown to the next person if the fan logs out while it is sent', async () => {
    const { fan, state } = await open();
    const done = fan.guess('0-5');
    fan.logOut();
    await done;
    expect(state().guesses).toEqual([]);
  });

  it('gets its points as soon as the over is finished', async () => {
    const { fan, state } = await open();
    await fan.guess('6-10');
    fan.onNews(scored(at(14), '0-5', 2)); // another over
    expect(state().guesses).toEqual([pending(at(15), '6-10')]);
    fan.onNews(scored(at(15), '0-5', 4));
    const points = pointsFor('6-10', '0-5');
    expect(state().guesses).toEqual([
      { ...pending(at(15), '6-10'), status: 'scored', actualRuns: 4, points },
    ]);
  });
});

describe('a guess that needs a login first', () => {
  const FORM = { name: 'Asha', email: 'a@example.com', password: 'secret' };

  it('is saved after the login, without another tap', async () => {
    const { fan, state } = await open(null);
    const done = fan.guess('6-10');
    await settle();
    expect(state()).toMatchObject({ guesses: [], isLoginOpen: true });
    expect(api.sendGuess).not.toHaveBeenCalled();
    await fan.enter(FORM);
    await done;
    expect(api.sendGuess).toHaveBeenCalledWith('asha', pending(at(15), '6-10'));
    expect(state()).toMatchObject({ isLoginOpen: false, remark: null });
    expect(state().guesses).toEqual([pending(at(15), '6-10')]);
  });

  it('is for the over that is open by then, and the page says so', async () => {
    const { fan, state, window } = await open(null);
    const done = fan.guess('6-10');
    window(at(16));
    window(at(17));
    await fan.enter(FORM);
    await done;
    expect(state().guesses).toEqual([pending(at(17), '6-10')]);
    expect(state().remark).toMatchObject({ over: at(17), code: 'moved' });
  });

  it('is for the next over if that one begins at the same moment', async () => {
    const { fan, state, window } = await open(null);
    const done = fan.guess('6-10');
    window(at(17));
    api.sendGuess.mockRejectedValueOnce(new ApiError('over_locked'));
    await fan.enter(FORM);
    await settle();
    expect(state().guesses).toEqual([]);
    window(at(18));
    await done;
    expect(state().guesses).toEqual([pending(at(18), '6-10')]);
    expect(state().remark).toMatchObject({ over: at(18), code: 'moved' });
  });

  it('does not wait for yet another over if the refusal comes late', async () => {
    const { fan, state, window } = await open(null);
    const done = fan.guess('6-10');
    api.sendGuess.mockImplementationOnce(async () => {
      window(at(16));
      throw new ApiError('over_locked');
    });
    await fan.enter(FORM);
    await done;
    expect(state().guesses).toEqual([pending(at(16), '6-10')]);
  });

  it('is still there after a wrong password', async () => {
    const { fan, state } = await open(null);
    const done = fan.guess('0-5');
    api.signUp.mockRejectedValueOnce(new ApiError('email_taken'));
    await expect(fan.enter(FORM)).rejects.toThrow('email_taken');
    await fan.enter(FORM);
    await done;
    expect(state().guesses).toEqual([pending(at(15), '0-5')]);
  });

  it('is forgotten if the visitor closes the login', async () => {
    const { fan, state } = await open(null);
    const done = fan.guess('0-5');
    fan.closeLogin();
    await done;
    void fan.login();
    await fan.enter(FORM);
    await settle();
    expect(state()).toMatchObject({ session: ASHA, guesses: [] });
    expect(api.sendGuess).not.toHaveBeenCalled();
  });

  it('is not lost if the old login has expired', async () => {
    const { fan, state } = await open();
    api.sendGuess.mockRejectedValueOnce(new ApiError('unauthorized'));
    const done = fan.guess('0-5');
    await settle();
    expect(state()).toMatchObject({ session: null, guesses: [], isLoginOpen: true });
    expect(saved).toBeNull();
    await fan.enter(FORM);
    await done;
    expect(state().guesses).toEqual([pending(at(15), '0-5')]);
  });

  it('gives way to the guess this fan has already made', async () => {
    const { fan, state } = await open(null);
    const done = fan.guess('0-5');
    onServer = [pending(at(15), '11+')];
    api.sendGuess.mockRejectedValueOnce(new ApiError('already_predicted'));
    await fan.enter(FORM);
    await done;
    expect(state().guesses).toEqual([pending(at(15), '11+')]);
    expect(state().remark?.code).toBe('already_predicted');
  });
});

describe('the guesses the server has', () => {
  const finished = (id: OverId): Guess => ({
    ...pending(id, '0-5'),
    ...{ status: 'scored', actualRuns: 5, points: 10 },
  });

  it('are there after a reload, and again after a lost connection', async () => {
    onServer = [pending(at(15), '0-5')];
    const { connect, state } = await open();
    expect(state().guesses).toEqual(onServer);
    onServer = [finished(at(15))]; // finished while we were away
    connect(at(17));
    await settle();
    expect(state().guesses).toEqual(onServer);
  });

  it('are asked for again when an innings ends, because some may be void now', async () => {
    onServer = [pending(at(16), '0-5'), pending(at(15), '0-5')];
    const { window, state } = await open();
    window(at(16));
    expect(api.fetchGuesses).toHaveBeenCalledTimes(1);
    onServer = [{ ...pending(at(16), '0-5'), status: 'void', points: 0 }, finished(at(15))];
    window(at(0, 2));
    await settle();
    expect(api.fetchGuesses).toHaveBeenCalledTimes(2);
    expect(state().guesses).toEqual(onServer);
    window(at(1, 2));
    window(at(1, 2, 2)); // an admin has started a new match
    expect(api.fetchGuesses).toHaveBeenCalledTimes(3);
  });

  it('never undo what the page has learned while the answer was on its way', async () => {
    onServer = [pending(at(15), '0-5')];
    const { connect, fan, state } = await open();
    connect();
    fan.onNews(scored(at(15), '0-5', 5));
    fan.onNews({ type: 'prediction_window', ...at(16), commit: '' });
    await fan.guess('11+');
    await settle();
    expect(state().guesses).toEqual([pending(at(16), '11+'), finished(at(15))]);
  });

  it('are not asked for without a login, and an expired login is forgotten quietly', async () => {
    await open(null);
    expect(api.fetchGuesses).not.toHaveBeenCalled();
    api.fetchGuesses.mockRejectedValueOnce(new ApiError('unauthorized'));
    const { state } = await open();
    expect(state()).toMatchObject({ session: null, isLoginOpen: false });
  });
});

describe('logging in and out', () => {
  it('remembers the login and gets the guesses of this fan', async () => {
    const { fan, state } = await open(null);
    void fan.login();
    onServer = [pending(at(15), '0-5')];
    await fan.enter({ email: 'a@example.com', password: 'secret' });
    await settle();
    expect(state()).toMatchObject({ session: ASHA, isLoginOpen: false, guesses: onServer });
    expect(saved).toEqual(ASHA);
    expect(api.logIn).toHaveBeenCalled();
  });

  it('signs up if there is a name', async () => {
    const { fan, state } = await open(null);
    await fan.enter({ name: 'Asha', email: 'a@example.com', password: 'secret' });
    expect(api.signUp).toHaveBeenCalled();
    expect(state().session).toEqual(ASHA);
  });

  it('lets a guest in with one tap, without asking for anything', async () => {
    const { fan, state } = await open(null);
    const waiting = fan.guess('6-10');
    await fan.enterAsGuest();
    await waiting;
    const guest = { name: expect.stringMatching(/^Guest \d{4}$/) };
    expect(api.signUp).toHaveBeenCalledWith(expect.objectContaining(guest));
    expect(state()).toMatchObject({ session: ASHA, isLoginOpen: false });
    expect(state().guesses).toEqual([pending(at(15), '6-10')]);

    fan.logOut();
    await fan.enterAsGuest();
    const [first, second] = api.signUp.mock.calls as unknown as [{ email: string }][];
    expect(first![0].email).not.toBe(second![0].email);
  });

  it('stays open if the login fails', async () => {
    const { fan, state } = await open(null);
    void fan.login();
    api.logIn.mockRejectedValueOnce(new ApiError('bad_credentials'));
    await expect(fan.enter({ email: 'a', password: 'b' })).rejects.toThrow('bad_credentials');
    expect(state()).toMatchObject({ session: null, isLoginOpen: true });
  });

  it('forgets everything about the fan, also what is still on its way', async () => {
    onServer = [pending(at(15), '0-5')];
    const { connect, fan, state } = await open();
    connect();
    fan.logOut();
    await settle();
    expect(state()).toMatchObject({ session: null, guesses: [] });
    expect(saved).toBeNull();
    api.logIn.mockResolvedValueOnce(DEV);
    onServer = [];
    await fan.enter({ email: 'dev@example.com', password: 'secret' });
    await settle();
    expect(state().guesses).toEqual([]);
  });
});

describe('the votes of all fans', () => {
  it('are kept for the open over only', async () => {
    const { fan, state, window } = await open();
    const split = (id: OverId, counts: string, locked = false) =>
      fan.onNews({ type: 'crowd_split', ...id, counts, locked });
    split(at(15), '1-2-3');
    expect(state().split?.counts).toBe('1-2-3');
    split(at(15), '1-2-4', true); // it has started
    window(at(16));
    expect(state().split).toBeNull(); // nothing to show for the next one yet
    split(at(15), '1-2-4'); // counted before the over started, but sent after it
    expect(state().split).toBeNull();
    split(at(16), '0-1-0');
    expect(state().split).toMatchObject({ ...at(16), counts: '0-1-0' });
  });
});

describe('the ranking', () => {
  it('is asked for when somebody looks at it', async () => {
    const { fan, state } = await open();
    expect(api.fetchRanking).not.toHaveBeenCalled();
    fan.watchRanking();
    await settle();
    expect(state().ranking).toHaveLength(30);
  });

  it('is the message itself if that has everybody', async () => {
    const { fan, state } = await open();
    fan.watchRanking();
    await settle();
    fan.onNews({ type: 'leaderboard', leaderboard: fans(19) });
    expect(state().ranking).toHaveLength(19);
    await settle();
    expect(api.fetchRanking).toHaveBeenCalledTimes(1);
  });

  it('is asked for again if the message has only the first 20, while somebody looks', async () => {
    const { fan } = await open();
    const news = async () => {
      fan.onNews({ type: 'leaderboard', leaderboard: fans(20) });
      await settle();
    };
    await news();
    expect(api.fetchRanking).toHaveBeenCalledTimes(0);
    const stop = fan.watchRanking();
    await news();
    expect(api.fetchRanking).toHaveBeenCalledTimes(2);
    stop();
    await news();
    expect(api.fetchRanking).toHaveBeenCalledTimes(2);
  });

  it('is asked for again after a lost connection', async () => {
    const { connect, fan } = await open();
    fan.watchRanking();
    connect();
    await settle();
    expect(api.fetchRanking).toHaveBeenCalledTimes(2);
  });

  it('keeps the last list if the server does not answer', async () => {
    const { connect, fan, state } = await open();
    fan.watchRanking();
    await settle();
    api.fetchRanking.mockRejectedValueOnce(new Error('offline'));
    connect();
    await settle();
    expect(state().ranking).toHaveLength(30);
  });
});
