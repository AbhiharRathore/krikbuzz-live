import { startInnings } from '@krikbuzz/shared/scoring';
import type { Bucket } from '@krikbuzz/shared/types';
import type { Express } from 'express';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { signToken } from '../src/auth/tokens';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import { listBalls } from '../src/matches/repo';
import { addPrediction } from '../src/predictions/repo';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { TEAMS } from '../src/simulator/roster';
import { tick } from '../src/simulator/ticker';
import { range } from './balls';
import { bowl, createTestDb, noBus } from './testDb';

const SECRET = 'test-secret-that-is-32-characters';
let app: Express;
let pool: pg.Pool;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ pool, drop } = await createTestDb());
  await migrate(pool);
  app = createApp({ pool, jwtSecret: SECRET, ring: new RingBuffer(), bus: noBus });
});
afterAll(() => drop());
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users, over_rolls CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
});

/** Creates `n` fans, the first one being the first to sign up. */
async function signUp(n: number): Promise<number[]> {
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO users (email, password_hash, name, created_at)
     SELECT 'fan' || n || '@example.com', 'x', 'Fan ' || n, now() + n * interval '1 s'
     FROM generate_series(1, $1::int) n RETURNING id`,
    [n],
  );
  return rows.map((row) => row.id);
}
const predict = (userId: number, body: object | string, matchId = 'demo') =>
  request(app)
    .post(`/api/matches/${matchId}/predictions`)
    .set('Authorization', `Bearer ${signToken({ id: userId, role: 'fan' }, SECRET)}`)
    .set('Content-Type', 'application/json')
    .send(body);
const over = (n: number, innings = 1, bucket: string = '6-10') => ({ innings, over: n, bucket });
const errorBody = (error: string) => ({ error, message: expect.any(String) });
const position = async () =>
  (await pool.query('SELECT cycle, cur_innings AS innings, cur_over AS over FROM matches')).rows[0];
const stored = async () =>
  (
    await pool.query(
      `SELECT user_id AS "userId", cycle, innings, over, bucket, status, points,
         actual_runs AS "actualRuns" FROM predictions ORDER BY id`,
    )
  ).rows;
/** Bowls until the first ball of this over has been bowled. */
async function bowlInto(innings: number, n: number) {
  while (true) {
    const now = await position();
    if (now.innings === innings && now.over === n) return;
    await bowl(pool, 1);
  }
}
/** Jumps to an innings 2 that needs `needed` runs, and starts with the over after `legalBalls`. */
async function jumpToChase(needed: number, legalBalls = 0) {
  await bowl(pool, 1); // makes the rolls of this match
  const innings = { ...startInnings(TEAMS.b.players, needed - 1), legalBalls };
  const state = { cycle: 1, battingFirst: 'a', innings, planned: [] };
  await pool.query('UPDATE matches SET state = $1', [state]);
}

describe('POST /api/matches/:id/predictions', () => {
  it('stores a prediction for the next over', async () => {
    const [fan] = await signUp(1);
    await bowl(pool, 1);
    const res = await predict(fan!, over(1));
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      prediction: {
        id: expect.any(Number),
        matchId: 'demo',
        userId: fan,
        cycle: 1,
        innings: 1,
        over: 1,
        bucket: '6-10',
        status: 'pending',
        actualRuns: null,
        points: null,
        createdAt: expect.any(Number),
      },
    });
    expect(Math.abs(res.body.prediction.createdAt - Date.now())).toBeLessThan(5000);
    expect(await stored()).toMatchObject([{ userId: fan, cycle: 1, innings: 1, over: 1 }]);
  });

  it('works before the first ball', async () => {
    const [fan] = await signUp(1);
    expect((await predict(fan!, over(0))).status).toBe(201);
  });

  it.each([
    ['the over after the next one', over(2)],
    ['the last over', over(19)],
    ['innings 2 during innings 1', over(0, 2)],
  ])('accepts %s', async (_name, body) => {
    const [fan] = await signUp(1);
    await bowl(pool, 1);
    const res = await predict(fan!, body);
    expect(res.status).toBe(201);
    expect(res.body.prediction).toMatchObject({ ...body, cycle: 1 });
  });

  it('accepts one prediction per fan and over, also when two come at once', async () => {
    const [fan, other] = await signUp(2);
    expect((await predict(fan!, over(3))).status).toBe(201);
    const again = await predict(fan!, over(3, 1, '11+'));
    expect(again.status).toBe(409);
    expect(again.body).toEqual(errorBody('already_predicted'));
    expect((await predict(other!, over(3))).status).toBe(201);
    expect((await predict(fan!, over(3, 2))).status).toBe(201); // another over
    const both = await Promise.all([1, 2].map(() => predict(fan!, over(4))));
    expect(both.map((res) => res.status).sort()).toEqual([201, 409]);
  });

  it('locks an over with its first ball, not a moment earlier', async () => {
    const fans = await signUp(3);
    await bowlInto(1, 1);
    for (const n of [0, 1]) {
      const res = await predict(fans[0]!, over(n));
      expect(res.status).toBe(409);
      expect(res.body).toEqual(errorBody('over_locked'));
    }
    // Bowl the rest of over 1. Over 2 is still open when it is finished.
    while ((await pool.query('SELECT state FROM matches')).rows[0].state.planned.length > 0) {
      await bowl(pool, 1);
    }
    expect((await predict(fans[1]!, over(1))).body.error).toBe('over_locked');
    expect((await predict(fans[1]!, over(2))).status).toBe(201);
    await bowl(pool, 1);
    expect((await predict(fans[2]!, over(2))).body.error).toBe('over_locked');
  });

  it('locks the overs of innings 1 that are left when innings 2 has begun', async () => {
    const [fan] = await signUp(1);
    await jumpToChase(200);
    await bowl(pool, 1);
    expect((await predict(fan!, over(19))).body.error).toBe('over_locked');
    expect((await predict(fan!, over(1, 2))).status).toBe(201);
  });

  it('takes predictions for the next match while the last over is bowled', async () => {
    const [fan] = await signUp(1);
    await jumpToChase(300, 19 * 6);
    await bowl(pool, 1);
    expect(await position()).toEqual({ cycle: 1, innings: 2, over: 19 });
    expect((await predict(fan!, over(19, 2))).body.error).toBe('over_locked'); // being bowled
    const res = await predict(fan!, over(0));
    expect(res.status).toBe(201);
    expect(res.body.prediction).toMatchObject({ cycle: 2, innings: 1, over: 0 });

    while ((await position()).cycle === 1) await bowl(pool, 1);
    const { rows } = await pool.query('SELECT counts FROM over_rolls WHERE cycle = 2 AND over = 0');
    expect(rows[0].counts).toBe('0-1-0'); // the vote counts
    expect((await stored())[0].status).toBe('pending');
    expect((await predict(fan!, over(0))).body.error).toBe('over_locked');
  });

  it('ignores fields a fan must not choose', async () => {
    const [fan, other] = await signUp(2);
    const cheat = { userId: other, cycle: 9, points: 1000, status: 'scored', id: 5 };
    expect((await predict(fan!, { ...over(1), ...cheat })).status).toBe(201);
    expect(await stored()).toMatchObject([
      { userId: fan, cycle: 1, points: null, status: 'pending' },
    ]);
  });

  it.each([
    {},
    { innings: 1, over: 1 },
    { over: 1, bucket: '0-5' },
    over(20),
    over(-1),
    over(1.5),
    over(1, 0),
    over(1, 3),
    { innings: '1', over: '1', bucket: '0-5' },
    over(1, 1, '0-6'),
    over(1, 1, ''),
    [over(1)],
    '{"innings":1,',
  ])('answers 400 to %j', async (body) => {
    const [fan] = await signUp(1);
    const res = await predict(fan!, body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual(errorBody('invalid_request'));
    expect(await stored()).toEqual([]);
  });

  it('checks the login first, then the match, then the body', async () => {
    const [fan] = await signUp(1);
    const anonymous = await request(app).post('/api/matches/nope/predictions').send({});
    expect(anonymous.status).toBe(401);
    const unknown = await predict(fan!, {}, 'nope');
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual(errorBody('match_not_found'));
  });
});

describe('GET /api/matches/:id/predictions', () => {
  const mine = (userId: number, matchId = 'demo') =>
    request(app)
      .get(`/api/matches/${matchId}/predictions`)
      .set('Authorization', `Bearer ${signToken({ id: userId, role: 'fan' }, SECRET)}`);

  it("gives a fan's own predictions, the newest over first, with the result", async () => {
    const [fan, other] = await signUp(2);
    await bowl(pool, 1);
    await predict(fan!, over(0, 2, '11+'));
    const { body } = await predict(fan!, over(1, 1, '0-5'));
    await predict(other!, over(1));
    await bowlInto(1, 2);
    const res = await mine(fan!);
    expect(res.status).toBe(200);
    expect(res.body.predictions).toEqual([
      expect.objectContaining({ innings: 2, over: 0, bucket: '11+', status: 'pending' }),
      {
        ...body.prediction,
        status: 'scored',
        actualRuns: expect.any(Number),
        points: expect.any(Number),
      },
    ]);
  });

  it('leaves out matches before the last one', async () => {
    const [fan] = await signUp(1);
    await pool.query(
      `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket)
       SELECT 'demo', $1, cycle, 1, 5, '0-5' FROM generate_series(1, 4) cycle`,
      [fan],
    );
    await pool.query('UPDATE matches SET cycle = 3');
    const { body } = await mine(fan!);
    // The next match, this one and the last one.
    expect(body.predictions.map((p: { cycle: number }) => p.cycle)).toEqual([4, 3, 2]);
  });

  it('checks the login first, then the match', async () => {
    expect((await request(app).get('/api/matches/nope/predictions')).status).toBe(401);
    const [fan] = await signUp(1);
    expect((await mine(fan!, 'nope')).body).toEqual(errorBody('match_not_found'));
    expect((await mine(fan!)).body).toEqual({ predictions: [] });
  });
});

describe('scoring', () => {
  const BUCKETS: Bucket[] = ['0-5', '6-10', '11+'];
  const bucketOf = (runs: number) => (runs <= 5 ? 0 : runs <= 10 ? 1 : 2);

  it('scores every over of a match at its last ball, and voids the overs that never start', async () => {
    const fans = await signUp(3); // each of them always predicts the same bucket
    for (const [i, fan] of fans.entries()) {
      await pool.query(
        `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket)
         SELECT 'demo', $1, 1, innings, over, $2
         FROM generate_series(1, 2) innings, generate_series(0, 19) over`,
        [fan, BUCKETS[i]],
      );
    }
    while ((await position()).cycle === 1) await bowl(pool, 1);

    const balls = (await listBalls(pool, 'demo', 0)).filter((ball) => ball.cycle === 1);
    const predictions = await stored();
    expect(predictions).toHaveLength(120);
    for (const { innings, over, bucket, ...result } of predictions) {
      const bowled = balls.filter((ball) => ball.innings === innings && ball.over === over);
      const runs = bowled.reduce((sum, ball) => sum + ball.runsBat + ball.extraRuns, 0);
      const distance = Math.abs(BUCKETS.indexOf(bucket) - bucketOf(runs));
      expect(result).toMatchObject(
        bowled.length > 0
          ? { status: 'scored', actualRuns: runs, points: [10, 3, 0][distance] }
          : { status: 'void', actualRuns: null, points: 0 },
      );
    }
  });

  it('happens in the transaction of the last ball, never before it', async () => {
    const [fan] = await signUp(1);
    await predict(fan!, over(0));
    await bowl(pool, 1);
    while ((await pool.query('SELECT state FROM matches')).rows[0].state.planned.length > 0) {
      expect((await stored())[0].status).toBe('pending');
      await bowl(pool, 1);
    }
    expect((await stored())[0].status).toBe('scored');
  });

  it('scores an over that ends early because the match is won, and voids the rest', async () => {
    const [fan] = await signUp(1);
    const four = { bowler: 'x', runsBat: 4, extraType: null, extraRuns: 0, wicket: null };
    await jumpToChase(3);
    await pool.query(`UPDATE matches SET state = jsonb_set(state, '{planned}', $1)`, [
      JSON.stringify([four]),
    ]);
    for (const n of range(0, 19)) await predict(fan!, over(n, 2, '0-5'));
    await bowl(pool, 1);
    const [first, ...rest] = await stored();
    expect(first).toMatchObject({ over: 0, status: 'scored', actualRuns: 4, points: 10 });
    expect(rest).toHaveLength(19);
    for (const { status, points } of rest) {
      expect({ status, points }).toEqual({ status: 'void', points: 0 });
    }
    expect((await predict(fan!, over(1, 2))).body.error).toBe('over_locked');
    expect((await predict(fan!, over(0))).body.prediction.cycle).toBe(2);
  });
});

it('never takes a late prediction, in 300 races with the first ball of an over', async () => {
  const fans = await signUp(4);
  while ((await position()).over < 1) await bowl(pool, 1);
  while ((await pool.query('SELECT state FROM matches')).rows[0].state.planned.length > 0) {
    await bowl(pool, 1);
  }
  const before = (await pool.query('SELECT * FROM matches')).rows[0];
  const over2 = { innings: 1, over: 2, bucket: '6-10' } as const;
  let accepted = 0;
  for (let round = 0; round < 300; round++) {
    // All at once, with the ball at a random place among the fans.
    const starts = fans.map((fan) => () => isAccepted(addPrediction(pool, 'demo', fan, over2)));
    starts.splice(Math.floor(Math.random() * 5), 0, () =>
      tick(pool, noBus, 'demo').then(() => false),
    );
    const votes = (await Promise.all(starts.map((start) => start()))).filter(Boolean).length;
    accepted += votes;
    const { rows } = await pool.query(
      `SELECT counts, (SELECT count(*) FROM predictions) AS stored
       FROM over_rolls WHERE innings = 1 AND over = 2`,
    );
    expect(rows[0]).toEqual({ counts: `0-${votes}-0`, stored: votes });

    // Back to the moment before the ball.
    await pool.query('DELETE FROM balls WHERE seq > $1', [before.last_seq]);
    await pool.query('DELETE FROM predictions');
    await pool.query('UPDATE matches SET state = $1, last_seq = $2, cur_over = $3', [
      ...[before.state, before.last_seq, before.cur_over],
    ]);
  }
  // Both answers must be common, or this test proves nothing.
  expect(accepted).toBeGreaterThan(200);
  expect(accepted).toBeLessThan(1000);
}, 60_000);

async function isAccepted(prediction: Promise<unknown>): Promise<boolean> {
  try {
    await prediction;
    return true;
  } catch (err) {
    expect(err).toMatchObject({ status: 409, code: 'over_locked' });
    return false;
  }
}

describe('GET /api/matches/:id/leaderboard', () => {
  /** Finished predictions, as [fan, points for each, cycle]. */
  async function addPoints(list: [fan: number, points: number[], cycle?: number][]) {
    for (const [fan, points, cycle = 1] of list) {
      for (const [i, value] of points.entries()) {
        await pool.query(
          `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket, status, points)
           VALUES ('demo', $1, $2, 1, $3, '0-5', 'scored', $4)`,
          [fan, cycle, i, value],
        );
      }
    }
  }
  const leaderboard = async (query = '') =>
    (await request(app).get(`/api/matches/demo/leaderboard${query}`)).body.leaderboard;

  it('is empty before the first prediction', async () => {
    const res = await request(app).get('/api/matches/demo/leaderboard');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ leaderboard: [] });
  });

  it('adds up the points of all matches, then exact hits, then the earliest signup', async () => {
    const [a, b, c, d, e] = await signUp(5);
    await addPoints([
      [d!, [3, 3, 3, 3]], // 12
      [a!, [10, 3], 1], // 13
      [b!, [10, 10]], // 20
      [c!, [3, 3]],
      [c!, [3, 3], 2], // 12, too, and signed up before d
      [e!, [10, 0, 0]],
      [e!, [0, 0], 2], // 10
    ]);
    expect(await leaderboard()).toEqual([
      { rank: 1, userId: b, name: 'Fan 2', points: 20 },
      { rank: 2, userId: a, name: 'Fan 1', points: 13 },
      { rank: 3, userId: c, name: 'Fan 3', points: 12 },
      { rank: 4, userId: d, name: 'Fan 4', points: 12 },
      { rank: 5, userId: e, name: 'Fan 5', points: 10 },
    ]);
  });

  it('puts more exact hits first when the points are equal', async () => {
    const [a, b] = await signUp(2);
    await addPoints([
      [a!, [...range(1, 10).map(() => 3), 0]],
      [b!, [10, 10, 10]],
    ]);
    expect((await leaderboard()).map((row: { userId: number }) => row.userId)).toEqual([b, a]);
  });

  it('lists every fan with a prediction, also those without points, and nobody else', async () => {
    const fans = await signUp(31);
    for (const fan of fans.slice(0, 30)) await predict(fan, over(1));
    const rows = await leaderboard();
    expect(rows).toHaveLength(30);
    expect(rows[29]).toEqual({ rank: 30, userId: fans[29], name: 'Fan 30', points: 0 });
  });

  it('shows only the current match with ?scope=match', async () => {
    const [a, b] = await signUp(2);
    await pool.query('UPDATE matches SET cycle = 2');
    await addPoints([
      [a!, [10, 10, 10], 1],
      [a!, [0], 2],
      [b!, [3], 2],
    ]);
    expect(await leaderboard('?scope=match')).toEqual([
      { rank: 1, userId: b, name: 'Fan 2', points: 3 },
      { rank: 2, userId: a, name: 'Fan 1', points: 0 },
    ]);
  });

  it('answers 404 for an unknown match', async () => {
    const res = await request(app).get('/api/matches/nope/leaderboard');
    expect(res.status).toBe(404);
    expect(res.body).toEqual(errorBody('match_not_found'));
  });
});
