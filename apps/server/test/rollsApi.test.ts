import { commitOf, verifyOver } from '@krikbuzz/shared/roll';
import type { Ball } from '@krikbuzz/shared/types';
import type { Express } from 'express';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { startNewMatch } from '../src/simulator/controls';
import { bowl, createTestDb, noBus } from './testDb';

let app: Express;
let pool: pg.Pool;
let drop: () => Promise<void>;
let ring: RingBuffer;

beforeAll(async () => {
  ({ pool, drop } = await createTestDb());
  await migrate(pool);
});
afterAll(() => drop());
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users, over_rolls CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
  ring = new RingBuffer();
  app = createApp({ pool, jwtSecret: 'x'.repeat(32), ring, bus: noBus });
});

interface Roll {
  cycle: number;
  innings: number;
  over: number;
  status: string;
  commit: string;
  counts: string | null;
  seed: string | null;
}
const rolls = async (): Promise<Roll[]> =>
  (await request(app).get('/api/matches/demo/rolls')).body.rolls;
const latest = async () =>
  (await pool.query('SELECT cycle, innings, over FROM balls ORDER BY seq DESC LIMIT 1')).rows[0];
const isAt = async (cycle: number, innings: number, over: number) => {
  const ball = await latest();
  return ball?.cycle === cycle && ball.innings === innings && ball.over === over;
};
async function bowlInto(cycle: number, innings: number, over: number) {
  while (!(await isAt(cycle, innings, over))) await bowl(pool, 1);
}
const count = (list: Roll[], status: string) => list.filter((r) => r.status === status).length;

describe('GET /api/matches/:id/rolls', () => {
  it('shows the promise for every over, and the votes once they are locked', async () => {
    await bowlInto(1, 1, 1);
    const list = await rolls();
    expect(list).toHaveLength(40);
    const none = { counts: null, seed: null };
    expect(list[0]).toEqual({
      ...{ cycle: 1, innings: 1, over: 0, status: 'finished' },
      ...{ commit: expect.stringMatching(/^[0-9a-f]{64}$/), counts: '0-0-0' },
      seed: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(await commitOf(list[0]!.seed!)).toBe(list[0]!.commit);
    expect(list[1]).toMatchObject({ over: 1, status: 'live', counts: '0-0-0', seed: null });
    expect(list[2]).toMatchObject({ over: 2, status: 'upcoming', ...none });
    expect(list[39]).toMatchObject({ innings: 2, over: 19, status: 'upcoming', ...none });
  });

  it('never contains the seed of an over that is not finished', async () => {
    await bowlInto(1, 1, 3);
    const { text } = await request(app).get('/api/matches/demo/rolls');
    const { rows } = await pool.query('SELECT seed FROM over_rolls WHERE revealed_at IS NULL');
    expect(rows).toHaveLength(37);
    for (const { seed } of rows) expect(text).not.toContain(seed);
  });

  it('gives a fan all that is needed to check every finished over', async () => {
    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, name) VALUES ('a@example.com', 'x', 'A') RETURNING id`,
    );
    await pool.query(
      `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket)
       SELECT 'demo', $1, 1, 1, n, '11+' FROM generate_series(0, 3) n`,
      [rows[0].id],
    );
    await bowlInto(1, 1, 5);
    const balls = (await pool.query('SELECT * FROM balls ORDER BY seq')).rows.map((row) => ({
      ...row,
      ...{ runsBat: row.runs_bat, extraType: row.extra_type, extraRuns: row.extra_runs },
    })) as Ball[];
    const finished = (await rolls()).filter((roll) => roll.status === 'finished');
    expect(finished.map((roll) => roll.counts)).toEqual([
      ...['0-0-1', '0-0-1', '0-0-1', '0-0-1', '0-0-0'],
    ]);
    for (const { seed, commit, counts, ...id } of finished) {
      const over = balls.filter((ball) => ball.over === id.over);
      expect(await verifyOver(seed!, commit, { ...id, counts: counts! }, over)).toBe(true);
      const oneMore = { ...id, counts: '0-0-2' };
      expect(await verifyOver(seed!, commit, oneMore, over)).toBe(false);
    }
  });

  it('promises the first overs of the next match before anybody can vote on them', async () => {
    await bowlInto(1, 2, 0);
    expect((await rolls()).at(-1)!.cycle).toBe(1);
    // The next match can be predicted from the start of the last over, or when this one is won.
    while (true) {
      const { state } = (await pool.query('SELECT state FROM matches')).rows[0];
      if (state.innings.complete || (await latest()).over === 19) break;
      await bowl(pool, 1);
    }
    const next = (await rolls()).filter((roll) => roll.cycle === 2);
    expect(next).toHaveLength(40);
    expect(count(next, 'upcoming')).toBe(40);
    await bowlInto(2, 1, 0);
    const now = (await rolls()).filter((roll) => roll.cycle === 2);
    expect(now.map((roll) => roll.commit)).toEqual(next.map((roll) => roll.commit)); // kept
  });

  it('marks overs that never started, and an over cut off by a new match', async () => {
    await bowlInto(1, 1, 2);
    await startNewMatch(pool, noBus, 'demo');
    const old = (await rolls()).filter((roll) => roll.cycle === 1);
    expect(old.slice(0, 4).map((roll) => roll.status)).toEqual([
      ...['finished', 'finished', 'abandoned', 'not_played'],
    ]);
    expect(old[2]).toMatchObject({ counts: '0-0-0', seed: null });
    expect(count(old, 'not_played')).toBe(37);
  });

  it('shows only the current match and the one before', async () => {
    for (const cycle of [2, 3]) {
      await bowl(pool, 1);
      await pool.query('UPDATE matches SET new_match_at = NULL');
      await startNewMatch(pool, noBus, 'demo');
      expect(await isAt(cycle, 1, 0)).toBe(true);
    }
    expect([...new Set((await rolls()).map((roll) => roll.cycle))]).toEqual([2, 3]);
  });

  it('answers 404 for an unknown match', async () => {
    const res = await request(app).get('/api/matches/nope/rolls');
    expect(res.status).toBe(404);
  });
});
