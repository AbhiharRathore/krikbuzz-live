import { setTimeout as sleep } from 'node:timers/promises';
import type { Ball } from '@krikbuzz/shared/types';
import type { BusMessage } from '../src/realtime/bus';
import type { Express } from 'express';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { signToken } from '../src/auth/tokens';
import { migrate } from '../src/db/migrate';
import { createPool } from '../src/db/pool';
import { seed } from '../src/db/seed';
import { listBalls, msUntilNextBall } from '../src/matches/repo';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { tick } from '../src/simulator/ticker';
import { range } from './balls';
import { bowl, createTestDb, noBus } from './testDb';

// Who may use POST /simulate is tested in auth.test.ts. This file is about what it does.

const SECRET = 'test-secret-that-is-32-characters';
const token = signToken({ id: 1, role: 'admin' }, SECRET);

/** Two servers that share one database, as during a deploy. Most tests use only the first. */
let app: Express;
let otherApp: Express;
let pool: pg.Pool;
let otherPool: pg.Pool;
let drop: () => Promise<void>;
let announced: Ball[];

beforeAll(async () => {
  let url: string;
  ({ pool, url, drop } = await createTestDb());
  await migrate(pool);
  otherPool = createPool(url);
  const publish = async (_client: unknown, message: BusMessage) => {
    if (message.type === 'ball') announced.push(message);
  };
  const bus = { ...noBus, publish };
  const deps = { jwtSecret: SECRET, ring: new RingBuffer(), bus };
  app = createApp({ ...deps, pool });
  otherApp = createApp({ ...deps, pool: otherPool });
});
afterAll(async () => {
  await otherPool.end();
  await drop();
});
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users, over_rolls CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
  announced = [];
});

const simulate = (body?: object, server = app) =>
  request(server)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${token}`)
    .send(body);
const match = async () => (await pool.query('SELECT * FROM matches')).rows[0];
const setMatch = (sql: string) => pool.query(`UPDATE matches SET ${sql}`);
const balls = () => listBalls(pool, 'demo', 0);
/** The newest ball as it was sent: its commentary comes after it. */
const newestAsSent = async () => ({
  ...(await balls()).at(-1)!,
  ...{ commentary: null, commentarySource: null },
});
const errorBody = (error: string) => ({ error, message: expect.any(String) });
/**
 * Plays `n` balls and then goes back to the normal pace. The latest ball is a second old, so a
 * step does not have to wait, and the next ball is 1.9 s away.
 */
async function play(n: number) {
  await setMatch(`next_ball_at = now() - interval '1 s'`);
  await bowl(pool, n);
  await pool.query(`UPDATE balls SET created_at = created_at - interval '1 s'`);
  await setMatch(`interval_ms = 2000, next_ball_at = now() + interval '1.9 s'`);
}

describe('step', () => {
  it.each([
    ['no body', undefined],
    ['{}', {}],
    ['only unknown fields', { count: 3, intervalMs: 'fast' }],
    ['its name', { action: 'step' }],
  ])('bowls one ball at once, for %s', async (_name, body) => {
    await play(8);
    const res = await simulate(body);
    expect(res.status).toBe(200);
    expect((await balls()).map((b) => b.seq)).toEqual(range(1, 9));
    expect(res.body).toEqual({ action: 'step', ball: await newestAsSent() });
    expect(announced).toEqual([res.body.ball]);
  });

  it('uses the lines of the AI, like the ball that comes by itself', async () => {
    const line = { text: 'Kale waits.', source: 'ai' as const };
    const commentator = { startOver: () => {}, lineFor: () => line };
    const deps = { pool, jwtSecret: SECRET, ring: new RingBuffer(), bus: noBus };
    await play(1);
    await simulate({}, createApp({ ...deps, commentator }));
    expect((await balls()).map((ball) => ball.commentarySource)).toEqual(['template', 'ai']);
  });

  it('can be a wicket or the last one of an innings, so it has the same effects', async () => {
    const seen: Ball[] = [];
    const afterBall = async (ball: Ball) => void seen.push(ball);
    const deps = { pool, jwtSecret: SECRET, ring: new RingBuffer(), bus: noBus };
    const { body } = await simulate({}, createApp({ ...deps, afterBall }));
    expect(seen).toEqual([body.ball]);
  });

  it('is followed by the next ball one interval later, so fans never wait longer', async () => {
    await play(8);
    await simulate();
    const wait = await msUntilNextBall(pool, 'demo');
    expect(wait).toBeLessThanOrEqual(2000);
    expect(wait).toBeGreaterThan(1500);
  });

  it('can bowl the very first ball', async () => {
    expect((await simulate()).body.ball).toMatchObject({ seq: 1, cycle: 1, over: 0 });
  });

  /** The time from each ball to the next, by the clock that fans see. */
  const gaps = (list: Ball[]) => list.slice(1).map((b, i) => b.serverTs - list[i]!.serverTs);

  it.each(['one server', 'two servers'])(
    'lets 5 steps that come together wait for each other, on %s',
    async (servers) => {
      await play(8);
      const second = servers === 'two servers' ? otherApp : app;
      const steps = await Promise.all(range(1, 5).map((i) => simulate({}, i % 2 ? app : second)));
      expect(steps.map((res) => res.status)).toEqual([200, 200, 200, 200, 200]);
      const bowled = steps.map((res) => res.body.ball).sort((a, b) => a.seq - b.seq);
      expect(bowled.map((b) => b.seq)).toEqual(range(9, 13));
      expect(Math.min(...gaps(bowled))).toBeGreaterThanOrEqual(500);
      expect(await balls()).toHaveLength(13);
    },
    10_000,
  );

  it('answers 429 to the steps of a flood that would wait more than 5 seconds', async () => {
    await play(8);
    const start = Date.now();
    const flood = await Promise.all(
      range(1, 50).map(async (i) => {
        const res = await simulate({}, i % 2 ? app : otherApp);
        return { status: res.status, body: res.body, tookMs: Date.now() - start };
      }),
    );
    const accepted = flood.filter((res) => res.status === 200);
    const refused = flood.filter((res) => res.status === 429);
    expect(accepted.length + refused.length).toBe(50);
    // Both servers share one queue: a ball every 500 ms, for 5 seconds.
    expect(accepted.length).toBeGreaterThanOrEqual(8);
    expect(accepted.length).toBeLessThanOrEqual(11);
    for (const { body } of refused) {
      expect(body).toEqual({ ...errorBody('rate_limited'), retryAfterMs: expect.any(Number) });
      expect(body.retryAfterMs).toBeGreaterThan(0);
    }
    expect(Math.max(...flood.map((res) => res.tookMs))).toBeLessThan(7000);
    // They hear it at once, not after waiting for nothing.
    expect(refused.filter((res) => res.tookMs < 3000).length).toBeGreaterThanOrEqual(35);
    const bowled = (await balls()).slice(8);
    expect(bowled).toHaveLength(accepted.length);
    expect(Math.min(...gaps(bowled))).toBeGreaterThanOrEqual(500);
  }, 15_000);

  it('never delays a normal ball while steps are waiting', async () => {
    await play(8);
    const steps = Promise.all(range(1, 6).map(() => simulate())); // more than the pool has room for
    await vi.waitFor(() => expect(announced).toHaveLength(1)); // the first one did not have to wait
    const first = announced[0]!.serverTs;

    try {
      // At 400 ms all the others wait for their turn. At 500 ms the second step finds that a
      // normal ball came first, so at 600 ms it is waiting again.
      for (const [seq, at] of [
        [10, 400],
        [11, 600],
      ] as const) {
        await sleep(Math.max(0, first + at - Date.now()));
        // Nobody holds a connection while waiting. A quick look at the database is fine.
        const allIdle = () => expect(pool.idleCount).toBe(pool.totalCount);
        await vi.waitFor(allIdle, { timeout: 150, interval: 5 });
        await setMatch(`next_ball_at = now() - interval '1 s'`);
        expect(await tick(pool, noBus, 'demo')).toMatchObject({ seq });
      }
    } finally {
      await steps; // even if something failed, or they would bowl in the middle of the next test
    }

    // The steps then keep their distance from the normal ball, too.
    expect((await steps).map((res) => res.status)).toEqual(range(1, 6).map(() => 200));
    const after = (await balls()).slice(10);
    expect(after.map((b) => b.seq)).toEqual(range(11, 16));
    expect(Math.min(...gaps(after))).toBeGreaterThanOrEqual(500);
  }, 10_000);
});

describe('speed', () => {
  it.each([500, 1000, 2500])('sets the pace to %i ms for 10 minutes', async (intervalMs) => {
    await play(8);
    const res = await simulate({ action: 'speed', intervalMs });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ action: 'speed', intervalMs, resetsAt: expect.any(Number) });
    const { speed_until } = await match();
    expect(res.body.resetsAt).toBe(speed_until.getTime());
    const { rows } = await pool.query(
      `SELECT extract(epoch FROM speed_until - now())::float AS s FROM matches`,
    );
    expect(rows[0].s).toBeGreaterThan(590);
    expect(rows[0].s).toBeLessThanOrEqual(600);

    await simulate();
    const wait = await msUntilNextBall(pool, 'demo');
    expect(wait).toBeLessThanOrEqual(intervalMs);
    expect(wait).toBeGreaterThan(intervalMs - 400);
  });

  it('does not bowl a ball itself', async () => {
    await play(8);
    await simulate({ action: 'speed', intervalMs: 500 });
    expect(await balls()).toHaveLength(8);
  });

  it('goes back to 2 seconds by itself when the 10 minutes are over', async () => {
    await play(8);
    await simulate({ action: 'speed', intervalMs: 500 });
    await simulate();
    expect((await match()).interval_ms).toBe(500);
    await setMatch(`speed_until = now() - interval '1 s'`);
    await simulate();
    expect((await match()).interval_ms).toBe(2000);
    expect(await msUntilNextBall(pool, 'demo')).toBeLessThanOrEqual(2000);
  });
});

describe('new_match', () => {
  it('starts the next match with its first ball, and seq goes on', async () => {
    await play(50);
    const res = await simulate({ action: 'new_match' });
    expect(res.status).toBe(200);
    const { cycle, battingFirst } = (await match()).state;
    expect({ cycle, battingFirst }).toEqual({ cycle: 2, battingFirst: 'b' });
    expect(res.body).toEqual({ action: 'new_match', ball: await newestAsSent() });
    expect(res.body.ball).toMatchObject({ seq: 51, cycle: 2, innings: 1, over: 0 });
    expect(res.body.ball.score.target).toBeNull();
    expect(res.body.ball.score.legalBalls).toBeLessThanOrEqual(1);
    expect(announced).toEqual([res.body.ball]);
    expect(await msUntilNextBall(pool, 'demo')).toBeLessThanOrEqual(2000);

    await setMatch(`next_ball_at = now() - interval '1 s'`);
    await bowl(pool, 20);
    expect((await balls()).map((b) => b.seq)).toEqual(range(1, 71));
    expect((await balls()).slice(50).every((b) => b.cycle === 2)).toBe(true);
    const { matches } = (await request(app).get('/api/matches')).body;
    expect(matches[0]).toMatchObject({ cycle: 2, innings: 1, latestSeq: 71 });
  });

  it('leaves the over it cuts off recognisable as abandoned, and its seed secret', async () => {
    await play(1);
    while ((await match()).cur_over < 1) await play(1); // now one ball of the second over
    await simulate({ action: 'new_match' });
    const { rows } = await pool.query(
      `SELECT over, revealed_at IS NOT NULL AS finished FROM over_rolls
       WHERE cycle = 1 AND counts IS NOT NULL ORDER BY innings, over`,
    );
    expect(rows).toEqual([
      { over: 0, finished: true },
      { over: 1, finished: false }, // started, never finished, and the match is gone: abandoned
    ]);
  });

  it('makes every open prediction of the old match void, but none for the new match', async () => {
    await play(3); // in the middle of the first over
    const { rows } = await pool.query('SELECT id FROM users');
    await pool.query(
      `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket, status, points)
       VALUES ('demo', $1, 1, 1, 0, '0-5', 'pending', NULL),  -- cut off
              ('demo', $1, 1, 1, 1, '11+', 'pending', NULL),  -- never starts
              ('demo', $1, 1, 2, 0, '11+', 'pending', NULL),
              ('demo', $1, 1, 2, 1, '6-10', 'scored', 10),
              ('demo', $1, 2, 1, 1, '6-10', 'pending', NULL)  -- the new match`,
      [rows[0].id],
    );
    await simulate({ action: 'new_match' });
    const after = await pool.query(
      'SELECT cycle, innings, over, status, points FROM predictions ORDER BY cycle, innings, over',
    );
    expect(after.rows).toEqual([
      { cycle: 1, innings: 1, over: 0, status: 'void', points: 0 },
      { cycle: 1, innings: 1, over: 1, status: 'void', points: 0 },
      { cycle: 1, innings: 2, over: 0, status: 'void', points: 0 },
      { cycle: 1, innings: 2, over: 1, status: 'scored', points: 10 },
      { cycle: 2, innings: 1, over: 1, status: 'pending', points: null },
    ]);
  });

  it('works once every 30 seconds', async () => {
    await play(8);
    expect((await simulate({ action: 'new_match' })).status).toBe(200);
    await setMatch(`new_match_at = new_match_at - interval '28 s'`);
    const res = await simulate({ action: 'new_match' });
    expect(res.status).toBe(429);
    expect(res.body).toEqual(errorBody('rate_limited'));
    expect(await match()).toMatchObject({ last_seq: 9, cycle: 2 });
    expect((await simulate()).status).toBe(200); // the other actions still work

    await setMatch(`new_match_at = new_match_at - interval '2 s'`);
    expect((await simulate({ action: 'new_match' })).body.ball).toMatchObject({ cycle: 3 });
  });

  it('starts only one match when two requests come at once', async () => {
    await play(8);
    const both = await Promise.all([1, 2].map(() => simulate({ action: 'new_match' })));
    expect(both.map((res) => res.status).sort()).toEqual([200, 429]);
    expect((await match()).cycle).toBe(2);
  });
});

const badBodies: object[] = [
  { action: 'pause' },
  { action: '' },
  { action: null },
  { action: 'speed' },
  { action: 'speed', intervalMs: 499 },
  { action: 'speed', intervalMs: 2501 },
  { action: 'speed', intervalMs: 1000.5 },
  { action: 'speed', intervalMs: '1000' },
  ['step'],
];
it.each(badBodies.map((body) => ({ body })))(
  'answers 400 and changes nothing for $body',
  async ({ body }) => {
    await play(8);
    const before = await match();
    const res = await simulate(body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual(errorBody('invalid_request'));
    expect(await match()).toEqual(before);
  },
);
