import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type pg from 'pg';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate';
import { createTestDb } from './testDb';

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
  expect(await migrate(pool)).toEqual(['001_init.sql']);
  expect(await tables()).toEqual([
    'balls',
    'chat_messages',
    'innings_summaries',
    'matches',
    'predictions',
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
  expect(results.flat()).toEqual(['001_init.sql']);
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
