import type { Ball, InningsSummary, Scorecard } from '@krikbuzz/shared/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBall, range } from '../../server/test/balls';
import type { MatchInfo } from '../src/live/api';
import type { FollowOptions, News } from '../src/live/socket';
import { createStore, type Visit } from '../src/live/store';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const teams = [{ name: 'A' }, { name: 'B' }];
const info = (change: Partial<MatchInfo> = {}) =>
  ({ cycle: 1, innings: 1, latestSeq: 0, teams, battingTeam: 'A', ...change }) as MatchInfo;

const card = (asOfSeq: number): Scorecard => ({ asOfSeq, firstSeq: 1, innings: [] });

/** A store, and a way to play the part of the connection and of the server. */
function open({ drawDelay = 0, saved = null as Visit | null } = {}) {
  let events!: Required<Omit<FollowOptions, 'connect'>>;
  let server = info();
  const fetchMatch = vi.fn(async () => server);
  const fetchBalls = vi.fn<(since: number) => Promise<Ball[]>>(async () => []);
  const fetchScorecard = vi.fn<() => Promise<Scorecard>>(async () => card(1));
  const onNews = vi.fn();
  const save = vi.fn<(visit: Visit | null) => void>();
  const store = createStore({
    onNews,
    follow: (given) => ((events = given as typeof events), { wake() {}, stop() {} }),
    fetchMatch,
    fetchBalls,
    fetchScorecard,
    drawDelay: () => drawDelay,
    memory: { load: () => saved, save },
  });
  const changes = vi.fn();
  store.subscribe(changes);
  store.start();
  const replay = (first: number, last: number, change: Partial<Ball> = {}) => {
    for (const seq of range(first, last)) events.onBall(fakeBall(seq, change), false);
  };
  return {
    store,
    changes,
    events,
    onNews,
    fetchMatch,
    fetchBalls,
    fetchScorecard,
    save,
    replay,
    state: store.getState,
    seqs: () => store.getState().balls.map((ball) => ball.seq),
    setServer: (change: Partial<MatchInfo>) => (server = info(change)),
  };
}

describe('the balls', () => {
  it('shows old balls once, when all of them are there, and then every new one', () => {
    const { changes, events, replay, seqs, state } = open();
    replay(1, 30);
    expect(changes).not.toHaveBeenCalled();
    events.onStatus('live');
    expect(changes).toHaveBeenCalledTimes(1);
    expect(seqs()).toEqual(range(1, 30));
    expect(state()).toMatchObject({ status: 'live', liveBall: null }); // nothing to play yet
    events.onBall(fakeBall(31), true);
    expect(seqs()).toEqual(range(1, 31));
    expect(state().liveBall?.seq).toBe(31);
  });

  it('can be completed with the older ones of this match', async () => {
    const { events, fetchBalls, replay, seqs, store } = open({ drawDelay: 700 });
    replay(11, 40);
    events.onStatus('live');
    fetchBalls.mockImplementationOnce(async () => {
      events.onBall(fakeBall(41), true); // on its way to the bat when the answer comes
      return range(1, 41).map((seq) => fakeBall(seq));
    });
    await store.loadFrom(1);
    expect(fetchBalls).toHaveBeenCalledWith(0);
    expect(seqs()).toEqual(range(1, 40));
    vi.advanceTimersByTime(700);
    expect(seqs()).toEqual(range(1, 41));
  });

  it('never get a hole, or lost, by asking for the older ones', async () => {
    const { events, fetchBalls, replay, seqs, store } = open();
    replay(11, 40);
    events.onStatus('live');
    fetchBalls.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await store.loadFrom(1);
    expect(seqs()).toEqual(range(11, 40));
    fetchBalls.mockImplementationOnce(async () => {
      events.onReset(); // the page had to start fresh in the meantime
      replay(5001, 5030);
      events.onStatus('live');
      return range(1, 40).map((seq) => fakeBall(seq));
    });
    await store.loadFrom(1);
    expect(seqs()).toEqual(range(5001, 5030));
    fetchBalls.mockImplementationOnce(async () => {
      events.onReset(); // and this time nothing has arrived yet
      return range(1, 40).map((seq) => fakeBall(seq));
    });
    await store.loadFrom(5000);
    expect(seqs()).toEqual(range(5001, 5030));
  });

  it('keeps the score on the page while it reconnects, also when it has to start fresh', () => {
    const { events, replay, seqs, state } = open();
    replay(1, 30);
    events.onStatus('live');
    events.onStatus('reconnecting');
    expect(state().status).toBe('reconnecting');
    events.onReset();
    replay(5001, 5010);
    events.onStatus('reconnecting'); // lost again in the middle of it
    expect(seqs()).toEqual(range(1, 30));
    replay(5011, 5030);
    events.onStatus('live');
    expect(seqs()).toEqual(range(5001, 5030));
  });

  it('does not play the last ball again after a reconnect', () => {
    const { events, replay, state } = open();
    events.onStatus('live');
    events.onBall(fakeBall(1), true);
    events.onStatus('reconnecting');
    replay(2, 3);
    events.onStatus('live');
    expect(state().liveBall).toBeNull();
  });

  it('forgets the old balls when it starts fresh, also if there are only a few new ones', () => {
    const { events, replay, seqs } = open();
    replay(1, 30);
    events.onStatus('live');
    events.onReset();
    replay(5001, 5003);
    events.onStatus('live');
    expect(seqs()).toEqual(range(5001, 5003));
  });

  it('keeps a whole match and no more, so that a page can stay open all day', () => {
    const { events, replay, seqs } = open();
    replay(1, 900);
    events.onStatus('live');
    events.onBall(fakeBall(901), true);
    expect(seqs()).toEqual(range(602, 901));
  });
});

describe('while the ground plays a ball', () => {
  /** A page that shows balls 1 to 10, with a ground that needs 0.7 s until the bat meets the ball. */
  function playing() {
    const page = open({ drawDelay: 700 });
    page.replay(1, 10);
    page.events.onStatus('live');
    return page;
  }

  it('gives the ball to the ground at once, and changes the score when the bat meets it', () => {
    const { events, seqs, state } = playing();
    events.onBall(fakeBall(11), true);
    expect(state().liveBall?.seq).toBe(11);
    vi.advanceTimersByTime(690);
    expect(seqs()).toEqual(range(1, 10));
    vi.advanceTimersByTime(20);
    expect(seqs()).toEqual(range(1, 11));
  });

  it('never waits after a reconnect, and shows no half-finished score', () => {
    const { events, replay, seqs } = playing();
    events.onBall(fakeBall(11), true);
    events.onStatus('reconnecting');
    expect(seqs()).toEqual(range(1, 11)); // the ball is known, so there is nothing to wait for
    replay(12, 13);
    vi.advanceTimersByTime(1000);
    expect(seqs()).toEqual(range(1, 11));
    events.onStatus('live');
    expect(seqs()).toEqual(range(1, 13));
  });

  it('holds back the news that comes with a ball, so that it does not give the ball away', () => {
    const { events, onNews } = playing();
    const news = { type: 'over_scored', over: 15 } as News;
    events.onNews(news);
    vi.advanceTimersByTime(690);
    expect(onNews).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20);
    expect(onNews).toHaveBeenCalledWith(news);
  });

  it('shows both balls if the second one comes too early', () => {
    const { events, seqs } = playing();
    events.onBall(fakeBall(11), true);
    vi.advanceTimersByTime(300);
    events.onBall(fakeBall(12), true);
    vi.advanceTimersByTime(700);
    expect(seqs()).toEqual(range(1, 12));
  });
});

describe('the line that follows a ball', () => {
  const line = (ballSeq: number) =>
    ({ type: 'commentary', ballSeq, text: `Line ${ballSeq}`, source: 'ai' }) as const;
  const lines = (balls: Ball[]) => balls.map(({ commentary }) => commentary);

  it('is there when the ball appears, and does not give the ball away before', () => {
    const { events, seqs, state } = open({ drawDelay: 700 });
    events.onStatus('live');
    events.onBall(fakeBall(1), true);
    events.onNews(line(1));
    vi.advanceTimersByTime(690);
    expect(seqs()).toEqual([]);
    vi.advanceTimersByTime(20);
    expect(state().balls).toEqual([fakeBall(1, { commentary: 'Line 1', commentarySource: 'ai' })]);
  });

  it('is added at once to a ball that is on the page already, and only to that one', () => {
    const { events, onNews, replay, state } = open({ drawDelay: 700 });
    replay(1, 3);
    events.onStatus('live');
    events.onNews(line(2));
    expect(lines(state().balls)).toEqual([null, 'Line 2', null]);
    vi.advanceTimersByTime(1000);
    expect(onNews).not.toHaveBeenCalled(); // it is not about guesses or the chat
  });

  it('is kept while the page catches up, and stays with the ball', () => {
    const { events, replay, state } = open();
    replay(1, 2);
    events.onNews(line(2));
    events.onNews(line(9)); // a ball that is still on its way will bring its line along
    expect(state().balls).toEqual([]);
    replay(3, 3);
    events.onStatus('live');
    events.onBall(fakeBall(4), true);
    expect(lines(state().balls)).toEqual([null, 'Line 2', null, null]);
  });
});

describe('the summary of an innings', () => {
  const summary: InningsSummary = {
    ...{ type: 'innings_summary', cycle: 1, innings: 1, text: 'They made 150.', source: 'ai' },
    highlights: [],
  };

  it('is announced for a moment when it comes, and stays on the page', () => {
    const { events, state } = open();
    events.onStatus('live');
    events.onNews(summary);
    expect(state()).toMatchObject({ summary, notice: 'The innings in short: see Scorecard.' });
    vi.advanceTimersByTime(6000);
    expect(state()).toMatchObject({ summary, notice: null });
  });

  it('is there for somebody who comes later, without a message', () => {
    const { events, state } = open();
    events.onNews(summary); // it comes right after "hello", before the balls
    expect(state()).toMatchObject({ summary, notice: null });
    events.onStatus('live');
    expect(state()).toMatchObject({ summary, notice: null });
  });

  it('shows its message for the whole time, also right after another one', () => {
    const { events, replay, state } = open();
    events.onStatus('live');
    events.onStatus('reconnecting');
    replay(1, 2);
    events.onStatus('live');
    vi.advanceTimersByTime(4000);
    events.onNews(summary);
    vi.advanceTimersByTime(5000);
    expect(state().notice).toContain('in short');
  });
});

describe('without a network', () => {
  it('says so at once, and keeps the score', () => {
    const { events, replay, seqs, state, store } = open();
    expect(state().isOffline).toBe(false);
    replay(1, 30);
    events.onStatus('live');
    store.setOnline(false);
    expect(state().isOffline).toBe(true);
    events.onStatus('reconnecting'); // the connection only notices seconds later
    events.onStatus('unreachable');
    expect(state().isOffline).toBe(true);
    expect(seqs()).toEqual(range(1, 30));
    store.setOnline(true);
    expect(state().isOffline).toBe(false);
  });

  it('believes a new ball more than the browser: the server may be on this computer', () => {
    const { events, state, store } = open();
    store.setOnline(false);
    events.onStatus('live');
    events.onBall(fakeBall(1), true);
    expect(state().isOffline).toBe(false);
  });
});

describe('the scorecard', () => {
  it('is there from the start, and again after every 6 balls, whatever the fan looks at', async () => {
    const { events, fetchScorecard, replay, state } = open();
    replay(1, 30);
    events.onStatus('live');
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchScorecard).toHaveBeenCalledTimes(1);
    expect(state().card).toEqual(card(1));
    for (const seq of range(31, 35)) events.onBall(fakeBall(seq), true);
    expect(fetchScorecard).toHaveBeenCalledTimes(1);
    events.onBall(fakeBall(36), true);
    expect(fetchScorecard).toHaveBeenCalledTimes(2);
  });

  it('is not asked for twice by a page that shows it', async () => {
    const { events, fetchScorecard, replay, store } = open();
    replay(1, 30);
    events.onStatus('live');
    for (const seq of range(31, 42)) {
      events.onBall(fakeBall(seq), true);
      void store.loadCard(); // the tab asks after every ball
    }
    expect(fetchScorecard).toHaveBeenCalledTimes(1 + 12);
  });

  it('is never replaced by an older one that was slower, or by nothing', async () => {
    const { fetchScorecard, state, store } = open();
    fetchScorecard.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
      return card(40);
    });
    void store.loadCard();
    fetchScorecard.mockResolvedValueOnce(card(41));
    await store.loadCard();
    await vi.advanceTimersByTimeAsync(1000);
    expect(state().card).toEqual(card(41));
    fetchScorecard.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await store.loadCard();
    expect(state().card).toEqual(card(41));
  });
});

describe('a visit without a network', () => {
  const saved: Visit = { match: info(), balls: [fakeBall(8), fakeBall(9)], card: card(8) };

  it('shows what the last visit saw, and then the match again', () => {
    const { events, replay, seqs, state, store } = open({ saved });
    store.setOnline(true);
    events.onStatus('reconnecting');
    expect(seqs()).toEqual([]); // with a network, an old score would only confuse
    store.setOnline(false);
    expect(state()).toMatchObject({ ...saved, isOffline: true });
    events.onStatus('unreachable');
    store.setOnline(true);
    events.onStatus('reconnecting');
    expect(seqs()).toEqual([8, 9]);
    events.onReset();
    replay(501, 530);
    events.onStatus('live');
    expect(seqs()).toEqual(range(501, 530));
    expect(state().notice).toBeNull();
  });

  it('does the same when there is a network, but no server', () => {
    const { events, seqs } = open({ saved });
    events.onStatus('unreachable');
    expect(seqs()).toEqual([8, 9]);
  });

  it('never replaces what this visit has seen', () => {
    const { events, replay, seqs, store } = open({ saved });
    replay(1, 30);
    events.onStatus('live');
    events.onStatus('reconnecting');
    events.onStatus('unreachable');
    store.setOnline(false);
    expect(seqs()).toEqual(range(1, 30));
  });

  it('is empty on a device that has never seen the match', () => {
    const { events, state, store } = open();
    store.setOnline(false);
    events.onStatus('unreachable');
    expect(state()).toMatchObject({ balls: [], match: null, card: null });
  });
});

describe('what is saved for that visit', () => {
  it('is the page after every new ball: the teams, the newest balls and the scorecard', async () => {
    const { events, replay, save } = open({ drawDelay: 700 });
    await events.newestSeq();
    replay(1, 30);
    events.onStatus('live');
    await vi.advanceTimersByTimeAsync(0);
    expect(save).not.toHaveBeenCalled();
    events.onBall(fakeBall(31), true);
    vi.advanceTimersByTime(700); // the bat meets the ball
    expect(save).toHaveBeenCalledTimes(1);
    const balls = range(12, 31).map((seq) => fakeBall(seq));
    expect(save).toHaveBeenCalledWith({ match: info(), balls, card: card(1) });
  });

  it('is not a ball without its teams', async () => {
    const { events, fetchMatch, save, setServer } = open();
    await events.newestSeq();
    events.onStatus('live');
    fetchMatch.mockRejectedValueOnce(new Error('no network'));
    setServer({ innings: 2 });
    events.onBall(fakeBall(1, { innings: 2 }), true); // the teams have changed sides
    await vi.advanceTimersByTimeAsync(0);
    expect(save).not.toHaveBeenCalled();
    events.onBall(fakeBall(2, { innings: 2 }), true);
    await vi.advanceTimersByTimeAsync(0);
    events.onBall(fakeBall(3, { innings: 2 }), true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0]!.match).toMatchObject({ innings: 2 });
  });
});

describe('the message after a lost connection', () => {
  /** A page that has seen balls 1 to 10 and then lost its connection. */
  function away() {
    const page = open();
    page.replay(1, 10);
    page.events.onStatus('live');
    page.events.onStatus('reconnecting');
    return page;
  }

  it('says what was missed, and goes away after a while', () => {
    const { events, state } = away();
    events.onBall(fakeBall(11, { runsBat: 4 }), false);
    events.onBall(fakeBall(12, { extraType: 'noball', extraRuns: 1, runsBat: 2 }), false);
    events.onBall(fakeBall(13, { wicket: { kind: 'bowled', playerOut: 'A' } }), false);
    expect(state().notice).toBeNull(); // not before everything is there
    events.onStatus('live');
    expect(state().notice).toBe("You're back. You missed 3 balls: 7 runs, 1 wicket.");
    vi.advanceTimersByTime(4000);
    expect(state().notice).not.toBeNull();
    vi.advanceTimersByTime(3000);
    expect(state().notice).toBeNull();
  });

  it('counts across several tries', () => {
    const { events, replay, state } = away();
    replay(11, 12, { runsBat: 1 });
    events.onStatus('reconnecting');
    replay(13, 13, { runsBat: 1 });
    events.onStatus('live');
    expect(state().notice).toBe("You're back. You missed 3 balls: 3 runs, 0 wickets.");
  });

  it('does not count the balls of the first visit, or of an earlier absence', () => {
    const { events, replay, state } = open();
    replay(1, 30);
    events.onStatus('live');
    expect(state().notice).toBeNull();
    events.onBall(fakeBall(31, { runsBat: 6 }), true);
    events.onStatus('reconnecting');
    replay(32, 32, { runsBat: 1 });
    events.onStatus('live');
    expect(state().notice).toBe("You're back. You missed 1 ball: 1 run, 0 wickets.");
    events.onStatus('reconnecting');
    replay(33, 33);
    events.onStatus('live');
    expect(state().notice).toBe("You're back. You missed 1 ball: 0 runs, 0 wickets.");
  });

  it('says nothing to somebody who is still waiting for the first ball', () => {
    const { events, state } = open();
    events.onReset();
    events.onStatus('live');
    events.onStatus('reconnecting');
    events.onReset();
    events.onStatus('live');
    expect(state().notice).toBeNull();
  });

  it('says nothing if nothing was missed', () => {
    const { events, state } = away();
    events.onStatus('live');
    expect(state().notice).toBeNull();
  });

  it('says so when the missed balls are gone, but only that time', () => {
    const { events, replay, state } = away();
    events.onReset();
    replay(5001, 5030);
    events.onStatus('live');
    expect(state().notice).toBe("You were away a while. Here's the match now.");
    events.onStatus('reconnecting');
    replay(5031, 5031);
    events.onStatus('live');
    expect(state().notice).toBe("You're back. You missed 1 ball: 0 runs, 0 wickets.");
  });

  it('shows a second message for its full time', () => {
    const { events, replay, state } = away();
    replay(11, 11);
    events.onStatus('live');
    vi.advanceTimersByTime(5000);
    events.onStatus('reconnecting');
    replay(12, 13);
    events.onStatus('live');
    vi.advanceTimersByTime(5000); // the time of the first message is over
    expect(state().notice).toMatch('You missed 2 balls');
  });
});

it('passes on news at once if the ground is not playing', () => {
  const { events, onNews } = open();
  const news = { type: 'crowd_split', counts: '1-2-3' } as News;
  events.onNews(news);
  expect(onNews).toHaveBeenCalledWith(news);
});

describe('the teams', () => {
  it('has them before the first ball, from the same question that starts the connection', async () => {
    const { events, state, setServer, fetchMatch } = open();
    setServer({ latestSeq: 87, title: 'A v B' });
    expect(await events.newestSeq()).toBe(87);
    expect(state().match).toMatchObject({ title: 'A v B' });
    expect(fetchMatch).toHaveBeenCalledTimes(1);
  });

  it('asks again when another team comes in to bat, and only then', async () => {
    const { events, state, setServer, fetchMatch } = open();
    await events.newestSeq();
    events.onStatus('live');
    events.onBall(fakeBall(1), true);
    events.onBall(fakeBall(2), true);
    expect(fetchMatch).toHaveBeenCalledTimes(1);
    setServer({ innings: 2 });
    events.onBall(fakeBall(3, { innings: 2 }), true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMatch).toHaveBeenCalledTimes(2);
    expect(state().match).toMatchObject({ innings: 2 });
    events.onBall(fakeBall(4, { innings: 2 }), true);
    expect(fetchMatch).toHaveBeenCalledTimes(2);
  });

  it('asks again at the first ball if nobody was batting yet', async () => {
    const { events, state, setServer } = open();
    setServer({ battingTeam: null });
    await events.newestSeq();
    events.onStatus('live');
    setServer({ battingTeam: 'B' });
    events.onBall(fakeBall(1), true);
    await vi.advanceTimersByTimeAsync(0);
    expect(state().match).toMatchObject({ battingTeam: 'B' });
  });

  it('asks again with the next ball if that failed', async () => {
    const { events, state, setServer, fetchMatch } = open();
    await events.newestSeq();
    events.onStatus('live');
    fetchMatch.mockRejectedValueOnce(new Error('no network'));
    events.onBall(fakeBall(1, { cycle: 2 }), true);
    await vi.advanceTimersByTimeAsync(0);
    expect(state().match).toMatchObject({ cycle: 1 });
    setServer({ cycle: 2 });
    events.onBall(fakeBall(2, { cycle: 2 }), true);
    await vi.advanceTimersByTimeAsync(0);
    expect(state().match).toMatchObject({ cycle: 2 });
  });
});
