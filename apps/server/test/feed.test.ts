import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import type { Bus } from '../src/realtime/bus';
import { type Feed, startFeed } from '../src/realtime/feed';
import { range } from './balls';
import { bowl, createTestDb, fillHistory } from './testDb';

let pool: pg.Pool;
let drop: () => Promise<void>;
let feed: Feed;
let sent: number[];

/** A bus that delivers only the balls the test lets through, as Redis may do after a restart. */
let deliver: (seq: number) => boolean;
let listener: Parameters<Bus['subscribe']>[0];
const lossyBus: Bus = {
  async publish(_client, ball) {
    if (ball.type !== 'ball') return;
    // Like NOTIFY: after the commit. Two turns of the event loop are enough in this test.
    if (deliver(ball.seq)) setTimeout(() => listener(ball), 20);
  },
  subscribe: (fn) => (listener = fn),
  stop: async () => {},
};

beforeAll(async () => {
  ({ pool, drop } = await createTestDb());
  await migrate(pool);
});
afterAll(() => drop());
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users, over_rolls CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
  sent = [];
  deliver = () => true;
});
afterEach(() => feed.stop());

const start = async (checkEveryMs = 50) => {
  feed = await startFeed(pool, lossyBus, 'demo', (ball) => sent.push(ball.seq), checkEveryMs);
};
const waitForSent = (expected: number[]) => vi.waitFor(() => expect(sent).toEqual(expected), 5000);

it('loads the history before it starts, without sending it out as new', async () => {
  await fillHistory(pool, 2300);
  await start();
  expect([feed.ring.oldestSeq, feed.ring.latestSeq]).toEqual([301, 2300]);
  expect(sent).toEqual([]);
});

it('passes on every new ball once, in order', async () => {
  await start();
  await bowl(pool, 10, lossyBus);
  await waitForSent(range(1, 10));
  await new Promise((resolve) => setTimeout(resolve, 150)); // time for the watchdog to repeat one
  expect(sent).toEqual(range(1, 10));
  expect(feed.ring.latestSeq).toBe(10);
});

it('gets balls from the database when the bus loses all of them', async () => {
  deliver = () => false;
  await start();
  await bowl(pool, 5, lossyBus);
  await waitForSent(range(1, 5));
});

it('fills the hole at once when the bus skips a ball, without waiting for the watchdog', async () => {
  deliver = (seq) => seq !== 3;
  await start(60_000);
  await bowl(pool, 6, lossyBus);
  await waitForSent(range(1, 6));
});

it('carries on after the database could not be reached', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  deliver = () => false;
  await start();
  await pool.query('ALTER TABLE matches RENAME TO matches_away');
  await vi.waitFor(() => expect(logged).toHaveBeenCalled(), 5000);
  await pool.query('ALTER TABLE matches_away RENAME TO matches');
  await bowl(pool, 2, lossyBus);
  await waitForSent([1, 2]);
  logged.mockRestore();
});
