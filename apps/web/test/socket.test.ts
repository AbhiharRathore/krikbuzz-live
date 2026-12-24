import type { Ball } from '@krikbuzz/shared/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBall, range } from '../../server/test/balls';
import { type ConnectionEvents, followMatch, type Following } from '../src/live/socket';

/** A server that keeps the newest balls, and connections that can fail in every way we know. */
class FakeServer {
  newest = 100;
  oldest = 1;
  online = true;
  connections: { since: number; on: ConnectionEvents; open: boolean }[] = [];

  connect = (since: number, on: ConnectionEvents) => {
    const connection = { since, on, open: this.online };
    this.connections.push(connection);
    // A real connection never answers at once.
    setTimeout(() => {
      if (!connection.open) return on.closed();
      const send = (message: object) => on.message(JSON.stringify(message));
      send({ type: 'hello', latestSeq: this.newest, oldestSeq: this.oldest });
      const from = Math.max(since + 1, this.oldest);
      for (const seq of range(from, this.newest)) send(fakeBall(seq));
      send({ type: 'replay_done', lastSeq: this.newest, truncated: from > since + 1 });
    }, 50);
    return { close: () => (connection.open = false) };
  };
  bowl = () => {
    this.newest += 1;
    for (const { on, open } of this.connections) {
      if (open) on.message(JSON.stringify(fakeBall(this.newest)));
    }
  };
  get latest() {
    return this.connections.at(-1)!;
  }
}

let server: FakeServer;
let following: Following;
let bowling: NodeJS.Timeout;
/** What the page would show. */
let shown: number[];
let liveBalls: Ball[];
let statuses: string[];
let news: { type: string }[];
const newestSeq = vi.fn(async () => {
  if (!server.online) throw new Error('offline');
  return server.newest;
});

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5); // no jitter: the first retry is after 500 ms
  newestSeq.mockClear();
  server = new FakeServer();
  shown = [];
  liveBalls = [];
  statuses = [];
  news = [];
  following = followMatch({
    connect: (since, on) => server.connect(since, on),
    newestSeq,
    onStatus: (status) => statuses.push(status),
    onReset: () => (shown = []),
    onBall: (ball, live) => {
      shown.push(ball.seq);
      if (live) liveBalls.push(ball);
    },
    onNews: (message) => news.push(message),
  });
  await vi.advanceTimersByTimeAsync(100);
  bowling = setInterval(() => server.bowl(), 2000);
});
afterEach(() => {
  following.stop();
  clearInterval(bowling);
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

describe('the news about guesses', () => {
  const send = (connection: { on: ConnectionEvents }, message: object) =>
    connection.on.message(JSON.stringify(message));

  it('is passed on, together with the first message of every connection', async () => {
    expect(news).toMatchObject([{ type: 'hello', latestSeq: 100 }]);
    send(server.latest, { type: 'crowd_split', counts: '1-2-3' });
    expect(news.at(-1)).toEqual({ type: 'crowd_split', counts: '1-2-3' });
    server.latest.on.closed();
    await wait(1);
    expect(news.at(-1)).toMatchObject({ type: 'hello' });
    expect(news).toHaveLength(3);
  });

  it('is ignored if it comes from an old connection', async () => {
    const old = server.latest;
    old.on.closed();
    await wait(1);
    const before = news.length;
    send(old, { type: 'crowd_split', counts: '9-9-9' });
    expect(news).toHaveLength(before);
  });
});

describe('a first visit', () => {
  it('starts with the newest 30 balls, and then shows every new one', async () => {
    expect(server.latest.since).toBe(70);
    expect(shown).toEqual(range(71, 100));
    expect(statuses).toEqual(['live']);
    await wait(6);
    expect(shown).toEqual(range(71, 103));
    expect(liveBalls.map((ball) => ball.seq)).toEqual([101, 102, 103]);
  });

  it('works when the match has not started', async () => {
    following.stop();
    server.newest = 0;
    server.oldest = 0;
    shown = [];
    following = followMatch({
      connect: server.connect,
      newestSeq,
      onStatus: () => {},
      onReset: () => {},
      onBall: (ball) => shown.push(ball.seq),
    });
    await wait(3);
    expect(shown).toEqual([1]);
  });

  it('keeps trying when the server cannot be reached', async () => {
    following.stop();
    server.online = false;
    statuses = [];
    following = followMatch({
      connect: server.connect,
      newestSeq,
      onStatus: (status) => statuses.push(status),
      onReset: () => {},
      onBall: () => {},
    });
    await wait(5);
    expect(new Set(statuses)).toEqual(new Set(['unreachable']));
    server.online = true;
    await wait(10);
    expect(statuses.at(-1)).toBe('live');
  });
});

describe('when the connection is lost', () => {
  const lose = () => {
    server.latest.open = false;
    server.latest.on.closed();
  };

  it('comes back with the last ball it has, without a gap or a repeat', async () => {
    await wait(4);
    lose();
    expect(statuses.at(-1)).toBe('reconnecting');
    await wait(1);
    expect(server.connections).toHaveLength(2);
    expect(server.latest.since).toBe(102);
    expect(statuses.at(-1)).toBe('live');
    await wait(7);
    expect(shown).toEqual(range(71, 106));
  });

  it('leaves at once when the server says that it is closing, and misses nothing', async () => {
    await wait(4);
    const old = server.latest;
    old.on.message(JSON.stringify({ type: 'closing', code: 1012, message: 'Restarting' }));
    expect(statuses.at(-1)).toBe('reconnecting');
    expect(old.open).toBe(false);
    old.on.closed(); // the connection ends as well, sooner or later
    await wait(0.6);
    expect(server.connections).toHaveLength(2);
    expect(server.latest.since).toBe(102);
    expect(statuses.at(-1)).toBe('live');
    expect(news.map(({ type }) => type)).toEqual(['hello', 'hello']);
    await wait(7);
    expect(shown).toEqual(range(71, server.newest));
  });

  it('says that it cannot reach the server once a try has failed, not before', async () => {
    server.online = false;
    lose();
    await wait(0.54); // the first try is on its way
    expect(statuses).toEqual(['live', 'reconnecting']);
    await wait(0.1);
    expect(statuses.at(-1)).toBe('unreachable');
    server.online = true;
    await wait(2);
    lose(); // and the next time, it starts over
    expect(statuses.slice(-2)).toEqual(['live', 'reconnecting']);
  });

  it('waits longer after every failure, up to 10 seconds, and starts over after a ball', async () => {
    server.online = false;
    lose();
    const times: number[] = [];
    for (let ms = 0; ms < 40_000; ms += 10) {
      const before = server.connections.length;
      await vi.advanceTimersByTimeAsync(10);
      if (server.connections.length > before) times.push(ms);
    }
    const waits = times.slice(1).map((time, i) => time - times[i]! - 50); // 50 ms to fail
    expect(waits.map((ms) => Math.round(ms / 500) * 500)).toEqual([
      1000, 2000, 4000, 8000, 10_000, 10_000,
    ]);

    server.online = true;
    await wait(15);
    lose();
    const before = server.connections.length;
    await wait(0.6);
    expect(server.connections).toHaveLength(before + 1);
  });

  it('also waits longer if the server sends old balls and then fails again and again', async () => {
    clearInterval(bowling);
    lose();
    for (let i = 0; i < 100; i++) {
      server.newest += 1; // there is always something to catch up on
      await vi.advanceTimersByTimeAsync(200);
      if (server.latest.open) lose();
    }
    // Every half second would be 30 attempts in 20 seconds.
    expect(server.connections.length).toBeLessThan(9);
  });

  it('spreads the retries, so that not everybody returns at the same moment', async () => {
    vi.mocked(Math.random).mockReturnValue(0);
    lose();
    await vi.advanceTimersByTimeAsync(240);
    expect(server.connections).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20);
    expect(server.connections).toHaveLength(2);
  });

  it('shows everything after 20 seconds without a network', async () => {
    await wait(4);
    // The network is gone, and nobody tells the page.
    server.online = false;
    server.latest.open = false;
    await wait(20);
    expect(statuses.at(-1)).toBe('unreachable');
    server.online = true;
    following.wake(); // the browser says "online"
    expect(statuses.at(-1)).toBe('reconnecting');
    await wait(0.1);
    expect(statuses.at(-1)).toBe('live');
    expect(shown).toEqual(range(71, server.newest));
  });

  it('is back within a second of "online", also if the network needs a moment more', async () => {
    server.online = false;
    lose();
    await wait(20); // by now it waits 8 to 10 seconds between two tries
    following.wake(); // this try still fails
    await wait(0.2);
    server.online = true;
    await wait(0.8);
    expect(statuses.at(-1)).toBe('live');
  });
});

describe('when the connection goes silent', () => {
  const silence = () => (server.latest.open = false); // still connected, but no more balls

  it('closes the silent connection', async () => {
    clearInterval(bowling); // the connection itself is fine, only the balls stop
    await wait(5);
    expect(server.connections.map(({ open }) => open)).toEqual([false, true]);
  });

  it('reconnects 4 seconds after the last ball', async () => {
    await wait(2); // a ball arrives
    silence();
    await wait(3.9);
    expect(server.connections).toHaveLength(1);
    expect(statuses).toEqual(['live']);
    await wait(1.2);
    expect(server.connections.map(({ open }) => open)).toEqual([false, true]);
    expect(statuses).toEqual(['live', 'reconnecting', 'live']);
    expect(shown).toEqual(range(71, server.newest));
  });

  it('does not mind the slowest pace of 2.5 seconds between balls', async () => {
    clearInterval(bowling);
    bowling = setInterval(() => server.bowl(), 2500);
    await wait(60);
    expect(server.connections).toHaveLength(1);
  });

  it('gives a connection 10 seconds to open, for slow networks', async () => {
    silence();
    server.connect = () => ({ close: () => true }); // never answers, never fails
    const attempts = vi.spyOn(server, 'connect');
    following.stop();
    following = followMatch({
      connect: (since, on) => server.connect(since, on),
      newestSeq,
      onStatus: () => {},
      onReset: () => {},
      onBall: () => {},
    });
    await wait(9.9);
    expect(attempts).toHaveBeenCalledTimes(1);
    await wait(1.2);
    expect(attempts).toHaveBeenCalledTimes(2);
  });

  it('gives a reconnect the same 10 seconds, not only 4', async () => {
    await wait(2);
    silence();
    const { connect } = server;
    server.connect = () => ({ close: () => true });
    await wait(5); // silence is noticed, and a new connection is opening
    const attempts = vi.spyOn(server, 'connect');
    await wait(9);
    expect(attempts).not.toHaveBeenCalled();
    server.connect = connect;
    await wait(5);
    expect(statuses.at(-1)).toBe('live');
  });

  it('tries less and less often if the whole match has stopped', async () => {
    clearInterval(bowling);
    await wait(60);
    // Every 4 seconds would be 14 attempts.
    expect(server.connections.length).toBeLessThan(8);
  });

  it('ignores what an old connection still sends', async () => {
    const old = server.latest;
    silence();
    await wait(6);
    const before = [...shown];
    old.on.message(JSON.stringify(fakeBall(999)));
    old.on.closed();
    expect(shown).toEqual(before);
    expect(statuses.at(-1)).toBe('live');
  });
});

describe('after a long sleep', () => {
  it('starts fresh after 3 hours, once, and does not reconnect in a loop', async () => {
    await wait(4);
    const connections = server.connections.length;
    // The phone sleeps: no timers run, the clock goes on, and the old balls are gone.
    server.latest.open = false;
    server.newest += 5400;
    server.oldest = server.newest - 1999;
    vi.setSystemTime(Date.now() + 3 * 3600 * 1000);
    following.wake();
    expect(statuses.at(-1)).toBe('reconnecting'); // not "live" while the old score is shown
    await wait(0.1);
    expect(shown).toEqual(range(server.newest - 29, server.newest));
    await wait(30);
    expect(shown).toEqual(range(server.newest - 44, server.newest));
    expect(server.connections).toHaveLength(connections + 1);
    expect(newestSeq).toHaveBeenCalledTimes(2);
  });

  it('catches up after 10 minutes, because those balls are still there', async () => {
    await wait(4);
    server.latest.open = false;
    server.newest += 300;
    vi.setSystemTime(Date.now() + 600 * 1000);
    following.wake();
    await wait(0.1);
    expect(shown).toEqual(range(71, server.newest));
  });

  it('starts again from the oldest ball if the server no longer has the missed ones', async () => {
    await wait(4);
    server.latest.open = false;
    server.newest += 3000;
    server.oldest = server.newest - 1999;
    server.latest.on.closed();
    await wait(1);
    expect(shown).toEqual(range(server.oldest, server.newest));
    expect(server.connections).toHaveLength(2);
  });
});

it('reconnects if a ball is missing, and never shows a gap', async () => {
  server.newest += 1; // this ball gets lost on the way
  await wait(3);
  expect(server.connections).toHaveLength(2);
  expect(server.latest.since).toBe(100);
  expect(shown).toEqual(range(71, server.newest));
});

it('ignores a ball it already has', async () => {
  server.latest.on.message(JSON.stringify(fakeBall(100)));
  expect(shown).toEqual(range(71, 100));
});

it('does not reconnect when the page is opened again and the connection still works', async () => {
  await wait(5);
  following.wake();
  await wait(1);
  expect(server.connections).toHaveLength(1);
  expect(statuses).toEqual(['live']);
});

it('does nothing more after stop', async () => {
  following.stop();
  await wait(20);
  expect(shown).toEqual(range(71, 100));
  expect(server.connections).toHaveLength(1);
});
