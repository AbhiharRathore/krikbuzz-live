import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate';
import { createTestDb } from './testDb';

const ALL_FILES = [
  '001_init.sql',
  '002_rolls_limits_push.sql',
  '003_admin_controls.sql',
  '004_predictions.sql',
];

let pool: pg.Pool;
let drop: () => Promise<void>;

beforeEach(async () => {
  ({ pool, drop } = await createTestDb());
});
afterEach(() => drop());

const tables = async () => {
  const { rows } = await pool.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`,
  );
  return rows.map((r) => r.table_name);
};

it('creates every table in the plan', async () => {
  expect(await migrate(pool)).toEqual(ALL_FILES);
  expect(await tables()).toEqual([
    'balls',
    'chat_messages',
    'innings_summaries',
    'llm_usage',
    'matches',
    'over_rolls',
    'predictions',
    'push_subscriptions',
    'rate_events',
    'schema_migrations',
    'users',
  ]);
});

it('does nothing the second time', async () => {
  await migrate(pool);
  expect(await migrate(pool)).toEqual([]);
});

it('applies each file once when two servers migrate at the same time', async () => {
  const results = await Promise.all([migrate(pool), migrate(pool)]);
  expect(results.flat()).toEqual(ALL_FILES);
});

it('upgrades a database with a match in progress without touching the match', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'krikbuzz-migrations-'));
  try {
    const first = new URL('../src/db/migrations/001_init.sql', import.meta.url);
    await copyFile(fileURLToPath(first), path.join(dir, '001_init.sql'));
    await migrate(pool, dir);
  } finally {
    await rm(dir, { recursive: true });
  }
  await pool.query(
    `INSERT INTO matches (id, title, team_a, team_b, cycle, last_seq, state)
     VALUES ('demo', 'A v B', 'A', 'B', 3, 1042, '{"over": 14}')`,
  );

  expect(await migrate(pool)).toEqual(ALL_FILES.slice(1));
  const { rows } = await pool.query(
    'SELECT cycle, last_seq, state, interval_ms, next_ball_at FROM matches',
  );
  expect(rows).toEqual([
    {
      cycle: 3,
      last_seq: 1042,
      state: { over: 14 },
      interval_ms: 2000,
      next_ball_at: expect.any(Date),
    },
  ]);
});

it('leaves nothing behind when a migration fails', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'krikbuzz-migrations-'));
  try {
    await writeFile(path.join(dir, '001_ok.sql'), 'CREATE TABLE a (id INT);');
    await writeFile(path.join(dir, '002_broken.sql'), 'CREATE TABLE b (id INT); SELECT nope;');
    await expect(migrate(pool, dir)).rejects.toThrow(/nope/);
    expect(await tables()).toEqual([]);
  } finally {
    await rm(dir, { recursive: true });
  }
});
