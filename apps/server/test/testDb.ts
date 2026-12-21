import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { createPool } from '../src/db/pool';

const BASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@localhost:5432/krikbuzz';

/** A new, empty database for one test file, so tests never touch development data. */
export async function createTestDb(): Promise<{ pool: pg.Pool; drop: () => Promise<void> }> {
  const name = `krikbuzz_test_${randomUUID().replaceAll('-', '')}`;
  await runOnServer(`CREATE DATABASE ${name}`);
  const url = new URL(BASE_URL);
  url.pathname = name;
  const pool = createPool(url.toString());
  const drop = async () => {
    await pool.end();
    await runOnServer(`DROP DATABASE ${name}`);
  };
  return { pool, drop };
}

async function runOnServer(sql: string): Promise<void> {
  const server = createPool(BASE_URL);
  try {
    await server.query(sql);
  } finally {
    await server.end();
  }
}
