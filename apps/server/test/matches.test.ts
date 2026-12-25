import type { Ball } from '@krikbuzz/shared/types';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import { listBalls } from '../src/matches/repo';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { startNewMatch } from '../src/simulator/controls';
import { bowl as bowlBalls, createTestDb, fillHistory, noBus } from './testDb';

let pool: pg.Pool;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ pool, drop } = await createTestDb());
  await migrate(pool);
});
afterAll(() => drop());
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users, over_rolls CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
});

const bowl = (n: number) => bowlBalls(pool, n);
/** A server that has just started: it loads its balls from the database. */
const get = async (path: string) => {
  const ring = new RingBuffer();
  for (const ball of await listBalls(pool, 'demo', 0)) ring.add(ball);
  return request(createApp({ pool, jwtSecret: 'x'.repeat(32), ring, bus: noBus })).get(path);
};
const getBalls = (query = '') => get(`/api/matches/demo/balls${query}`);
const seqs = (body: { balls: { seq: number }[] }) => body.balls.map((b) => b.seq);

describe('GET /api/matches', () => {
  it('lists the demo match before its first ball', async () => {
    const res = await get('/api/matches');
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      matches: [
        {
          id: 'demo',
          title: 'Konkan Comets v Malwa Meteors',
          teamA: 'Konkan Comets',
          teamB: 'Malwa Meteors',
          teams: [
            { name: 'Konkan Comets', shortName: 'Comets', color: '#e2452b' },
            { name: 'Malwa Meteors', shortName: 'Meteors', color: '#1f55e0' },
          ],
          firstInnings: null,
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
          predictionWindow: { cycle: 1, innings: 1, over: 0 },
        },
      ],
    });
  });

  it('shows the live score, the batting team and the open over', async () => {
    await bowl(3);
    const [match] = (await get('/api/matches')).body.matches;
    const last = (await getBalls()).body.balls.at(-1);
    expect(match).toMatchObject({ latestSeq: 3, innings: 1, scoreboard: last.score });
    expect(['Konkan Comets', 'Malwa Meteors']).toContain(match.battingTeam);
    expect(match.predictionWindow).toEqual({ cycle: 1, innings: 1, over: 1 });
    expect(match.firstInnings).toBeNull(); // it is not over yet
  });

  it('keeps the score of the first innings during the second one, but not in the next match', async () => {
    const match = async () => (await get('/api/matches')).body.matches[0];
    while ((await match()).innings === 1) await bowl(1);
    const balls: Ball[] = (await getBalls()).body.balls;
    const first = balls.filter((ball) => ball.innings === 1).at(-1)!.score;
    expect(first.target).toBeNull();
    expect((await match()).firstInnings).toEqual(first);
    await startNewMatch(pool, noBus, 'demo');
    expect(await match()).toMatchObject({ cycle: 2, innings: 1, firstInnings: null });
  });
});

it('no public response contains a secret seed or the rest of the over', async () => {
  await bowl(9);
  const { rows } = await pool.query('SELECT seed FROM over_rolls');
  expect(rows).toHaveLength(40);
  for (const url of ['/api/matches', '/api/matches/demo/balls']) {
    const { text } = await get(url);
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
      winChance: expect.any(Number),
      commentary: expect.any(String),
      commentarySource: 'template',
      serverTs: expect.any(Number),
    });
    // From this server's clock, not the database's: Docker's clock drifts by seconds.
    expect(ball.serverTs).toBeGreaterThanOrEqual(before);
    expect(ball.serverTs).toBeLessThanOrEqual(Date.now());
  });

  it('says when the commentary of a ball is by the AI', async () => {
    await bowl(1);
    await pool.query(`UPDATE balls SET commentary = 'Driven!', commentary_source = 'ai'`);
    const [ball] = (await getBalls()).body.balls;
    expect(ball).toMatchObject({ commentary: 'Driven!', commentarySource: 'ai' });
  });

  describe('when the match has run for a long time', () => {
    beforeEach(() => fillHistory(pool, 2500));

    it('since=0 returns the newest 2,000 balls, and says that older ones are missing', async () => {
      const { body } = await getBalls('?since=0');
      expect(body.balls).toHaveLength(2000);
      expect(body.balls[0].seq).toBe(501);
      expect(body.balls.at(-1).seq).toBe(2500);
      expect(body.truncated).toBe(true);
    });

    it('since=0 keeps moving on with every new ball', async () => {
      await bowl(1);
      const { body } = await getBalls('?since=0');
      expect(body.balls).toHaveLength(2000);
      expect(body.balls.at(-1).seq).toBe(2501);
    });

    it.each([
      [499, 2000, true], // ball 500 is gone
      [500, 2000, false], // nothing is missing after ball 500
      [2498, 2, false],
      [2500, 0, false],
      [9999, 0, false],
    ])('since=%i returns %i balls, truncated: %s', async (since, count, truncated) => {
      const { body } = await getBalls(`?since=${since}`);
      expect(body.balls).toHaveLength(count);
      // A complete answer is exactly {balls}, as in the contract.
      expect(Object.keys(body)).toEqual(truncated ? ['balls', 'truncated'] : ['balls']);
    });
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
    const res = await get('/api/matches/nope/balls?since=0');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'match_not_found', message: expect.any(String) });
    // Postgres does not take this character at all.
    expect((await get('/api/matches/demo%00/balls')).status).toBe(400);
  });
});
