import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import { bowlNextBall, startSimulator } from '../src/simulator/runner';
import { createTestDb } from './testDb';

let pool: pg.Pool;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ pool, drop } = await createTestDb());
  await migrate(pool);
});
afterAll(() => drop());
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
});
afterEach(() => vi.restoreAllMocks());

const match = async () => (await pool.query('SELECT * FROM matches')).rows[0];
const balls = async () => (await pool.query('SELECT * FROM balls ORDER BY seq')).rows;
const seqs = async () => (await balls()).map((b) => b.seq);
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

it('stores each ball with the next seq and saves the match state', async () => {
  for (let i = 0; i < 10; i++) await bowlNextBall(pool, 'demo');
  expect(await seqs()).toEqual(upTo(10));

  const { last_seq, cycle, state } = await match();
  expect({ last_seq, cycle }).toEqual({ last_seq: 10, cycle: 1 });
  const last = (await balls()).at(-1);
  expect(last).toMatchObject({ match_id: 'demo', cycle: 1, innings: 1, commentary: null });
  expect(last.score).toMatchObject({
    runs: state.innings.runs,
    wickets: state.innings.wickets,
    legalBalls: state.innings.legalBalls,
  });
});

it('gives every ball its own seq when several are bowled at the same moment', async () => {
  await Promise.all(upTo(8).map(() => bowlNextBall(pool, 'demo')));
  expect(await seqs()).toEqual(upTo(8));
});

it('changes nothing if storing the ball fails, so seq has no gaps', async () => {
  await bowlNextBall(pool, 'demo');
  const before = await match();
  // Occupy seq 2, so the next insert breaks the primary key.
  await pool.query(
    `INSERT INTO balls (match_id, seq, cycle, innings, over, ball_in_over, batter, non_striker,
       bowler, is_legal, score) VALUES ('demo', 2, 1, 1, 0, 1, 'x', 'y', 'z', true, '{}')`,
  );
  await expect(bowlNextBall(pool, 'demo')).rejects.toMatchObject({ code: '23505' });
  expect(await match()).toEqual(before);

  await pool.query('DELETE FROM balls WHERE seq = 2');
  await bowlNextBall(pool, 'demo');
  expect(await seqs()).toEqual([1, 2]);
});

it('fails clearly for a match that does not exist', async () => {
  await expect(bowlNextBall(pool, 'nope')).rejects.toThrow(/nope/);
});

it('loops into cycle 2 without resetting seq', async () => {
  while ((await match()).cycle === 1) await bowlNextBall(pool, 'demo');
  const all = await balls();
  expect(all.map((b) => b.seq)).toEqual(upTo(all.length));
  expect(all.at(-1)).toMatchObject({ cycle: 2, innings: 1, over: 0 });
  expect(all.at(-2)).toMatchObject({ cycle: 1, innings: 2 });
}, 30_000); // a whole match, about 250 transactions

it('keeps bowling on a timer, stops when told, and a restart continues the match', async () => {
  const first = startSimulator(pool, 'demo', 20);
  await vi.waitFor(async () => expect((await balls()).length).toBeGreaterThanOrEqual(5), 5000);
  await first.stop();
  const stoppedAt = (await balls()).length;
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(await balls()).toHaveLength(stoppedAt);

  const second = startSimulator(pool, 'demo', 20);
  await vi.waitFor(
    async () => expect((await balls()).length).toBeGreaterThanOrEqual(stoppedAt + 3),
    5000,
  );
  await second.stop();
  const all = await balls();
  expect(all.map((b) => b.seq)).toEqual(upTo(all.length));
  const legal = all.filter((b) => b.is_legal && b.innings === 1).length;
  expect(all.at(-1).score.legalBalls).toBe(legal);
});

it('carries on after a failed tick', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  await pool.query('ALTER TABLE balls RENAME TO balls_away');
  const simulator = startSimulator(pool, 'demo', 20);
  await vi.waitFor(() => expect(logged).toHaveBeenCalled(), 5000);
  await pool.query('ALTER TABLE balls_away RENAME TO balls');
  await vi.waitFor(async () => expect((await balls()).length).toBeGreaterThanOrEqual(2), 5000);
  await simulator.stop();
  expect((await seqs())[0]).toBe(1);
});
