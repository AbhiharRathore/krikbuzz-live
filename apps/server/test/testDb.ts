import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { createPool } from '../src/db/pool';
import { tick } from '../src/simulator/ticker';

const BASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@localhost:5432/krikbuzz';

/** A new, empty database for one test file, so tests never touch development data. */
export async function createTestDb(): Promise<{
  pool: pg.Pool;
  url: string;
  drop: () => Promise<void>;
}> {
  const name = `krikbuzz_test_${randomUUID().replaceAll('-', '')}`;
  await runOnServer(`CREATE DATABASE ${name}`);
  const url = new URL(BASE_URL);
  url.pathname = name;
  const pool = createPool(url.toString());
  const drop = async () => {
    await pool.end();
    await runOnServer(`DROP DATABASE ${name}`);
  };
  return { pool, url: url.toString(), drop };
}

async function runOnServer(sql: string): Promise<void> {
  const server = createPool(BASE_URL);
  try {
    await server.query(sql);
  } finally {
    await server.end();
  }
}

/** Bowls `n` balls at once: with an interval of 0, the next ball is always due. */
export async function bowl(pool: pg.Pool, n: number): Promise<void> {
  await pool.query('UPDATE matches SET interval_ms = 0');
  for (let i = 0; i < n; i++) {
    if (!(await tick(pool, 'demo'))) throw new Error('no ball was due');
  }
}

/** Makes the demo match look as if it has already seen `n` balls. The next ball starts a new match. */
export async function fillHistory(pool: pg.Pool, n: number): Promise<void> {
  await pool.query(
    `INSERT INTO balls (match_id, seq, cycle, innings, over, ball_in_over, batter, non_striker,
       bowler, is_legal, score)
     SELECT 'demo', n, 1, 1, 0, 1, 'x', 'y', 'z', true, '{}' FROM generate_series(1, $1::int) n`,
    [n],
  );
  await pool.query('UPDATE matches SET last_seq = $1', [n]);
}
