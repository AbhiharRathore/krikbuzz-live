import type { Express } from 'express';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import { bowl as bowlBalls, createTestDb } from './testDb';

let app: Express;
let pool: pg.Pool;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ pool, drop } = await createTestDb());
  await migrate(pool);
  app = createApp({ pool, jwtSecret: 'x'.repeat(32) });
});
afterAll(() => drop());
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
});

const bowl = (n: number) => bowlBalls(pool, n);
const getBalls = (query = '') => request(app).get(`/api/matches/demo/balls${query}`);
const seqs = (body: { balls: { seq: number }[] }) => body.balls.map((b) => b.seq);

describe('GET /api/matches', () => {
  it('lists the demo match before its first ball', async () => {
    const res = await request(app).get('/api/matches');
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      matches: [
        {
          id: 'demo',
          title: 'Konkan Comets v Malwa Meteors',
          teamA: 'Konkan Comets',
          teamB: 'Malwa Meteors',
          cycle: 1,
          innings: 1,
          battingTeam: null,
          latestSeq: 0,
          scoreboard: {
            runs: 0,
            wickets: 0,
            overs: '0.0',
            legalBalls: 0,
            runRate: 0,
            target: null,
            requiredRate: null,
          },
          predictionWindow: { innings: 1, over: 0 },
        },
      ],
    });
  });

  it('shows the live score, the batting team and the open over', async () => {
    await bowl(3);
    const [match] = (await request(app).get('/api/matches')).body.matches;
    const last = (await getBalls()).body.balls.at(-1);
    expect(match).toMatchObject({ latestSeq: 3, innings: 1, scoreboard: last.score });
    expect(['Konkan Comets', 'Malwa Meteors']).toContain(match.battingTeam);
    expect(match.predictionWindow).toEqual({ innings: 1, over: 1 });
  });
});

it('no public response contains a secret seed or the rest of the over', async () => {
  await bowl(9);
  const { rows } = await pool.query('SELECT seed FROM over_rolls');
  expect(rows).toHaveLength(40);
  for (const url of ['/api/matches', '/api/matches/demo/balls']) {
    const { text } = await request(app).get(url);
    expect(rows.filter(({ seed }) => text.includes(seed))).toEqual([]);
    expect(text).not.toMatch(/planned|seed|detail/);
  }
});

describe('GET /api/matches/:id/balls', () => {
  it('returns every ball after `since`, in order', async () => {
    await bowl(8);
    const res = await getBalls('?since=5');
    expect(res.status).toBe(200);
    expect(seqs(res.body)).toEqual([6, 7, 8]);
    expect(Object.keys(res.body)).toEqual(['balls']);
  });

  it('returns all balls for since=0 and when `since` is left out', async () => {
    await bowl(3);
    expect(seqs((await getBalls('?since=0')).body)).toEqual([1, 2, 3]);
    expect(seqs((await getBalls()).body)).toEqual([1, 2, 3]);
  });

  it('returns an empty list when there is nothing newer', async () => {
    await bowl(2);
    expect((await getBalls('?since=2')).body).toEqual({ balls: [] });
    expect((await getBalls('?since=999')).body).toEqual({ balls: [] });
  });

  it('sends each ball in the format of docs/API.md', async () => {
    const before = Date.now();
    await bowl(1);
    const [ball] = (await getBalls()).body.balls;
    expect(ball).toStrictEqual({
      type: 'ball',
      seq: 1,
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 0,
      ballInOver: expect.any(Number),
      batter: expect.any(String),
      nonStriker: expect.any(String),
      bowler: expect.any(String),
      runsBat: expect.any(Number),
      extraType: ball.extraType,
      extraRuns: expect.any(Number),
      isLegal: expect.any(Boolean),
      freeHit: false,
      wicket: ball.wicket,
      score: {
        runs: expect.any(Number),
        wickets: expect.any(Number),
        overs: expect.any(String),
        legalBalls: expect.any(Number),
        runRate: expect.any(Number),
        target: null,
        requiredRate: null,
      },
      serverTs: expect.any(Number),
    });
    // From this server's clock, not the database's: Docker's clock drifts by seconds.
    expect(ball.serverTs).toBeGreaterThanOrEqual(before);
    expect(ball.serverTs).toBeLessThanOrEqual(Date.now());
  });

  it('returns at most 10,000 balls and says where to continue', async () => {
    await pool.query(
      `INSERT INTO balls (match_id, seq, cycle, innings, over, ball_in_over, batter, non_striker,
         bowler, is_legal, score)
       SELECT 'demo', n, 1, 1, 0, 1, 'x', 'y', 'z', true, '{}' FROM generate_series(1, 10001) n`,
    );
    const first = (await getBalls('?since=0')).body;
    expect(first.balls).toHaveLength(10_000);
    expect(first).toMatchObject({ hasMore: true, nextSince: 10_000 });
    const rest = (await getBalls(`?since=${first.nextSince}`)).body;
    expect(seqs(rest)).toEqual([10_001]);
    expect(rest).not.toHaveProperty('hasMore');
  });

  it.each(['abc', '-1', '1.5', '', '1e3', '99999999999999999999'])(
    'returns 400 for since=%s',
    async (since) => {
      const res = await getBalls(`?since=${since}`);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'invalid_request', message: expect.any(String) });
    },
  );

  it('returns 400 when `since` is given twice', async () => {
    expect((await getBalls('?since=1&since=2')).status).toBe(400);
  });

  it('returns 404 for an unknown match', async () => {
    const res = await request(app).get('/api/matches/nope/balls?since=0');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'match_not_found', message: expect.any(String) });
  });
});
