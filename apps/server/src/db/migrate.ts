import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { loadConfig } from '../config';
import { createPool } from './pool';
import { seed } from './seed';

const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations', import.meta.url));

/** Applies the .sql files that have not run yet, in name order. Returns the ones it applied. */
export async function migrate(pool: pg.Pool, dir = MIGRATIONS_DIR): Promise<string[]> {
  const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort();
  const client = await pool.connect();
  try {
    // One transaction for everything: either all pending files apply, or none do.
    await client.query('BEGIN');
    // Makes a second server that starts at the same time wait here. Released at COMMIT.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('krikbuzz:migrate'))`);
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
    );
    const { rows } = await client.query<{ name: string }>('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((row) => row.name));
    const pending = files.filter((file) => !done.has(file));
    for (const file of pending) {
      await client.query(await readFile(path.join(dir, file), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    }
    await client.query('COMMIT');
    return pending;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  try {
    const applied = await migrate(pool);
    console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'No new migrations');
    await seed(pool, config);
    console.log('Seeded the demo match and the admin account');
  } finally {
    await pool.end();
  }
}

// Run only as `npm run migrate`, not when a test imports this file.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    console.error('Migration failed:', err instanceof Error ? err.message || err : err);
    process.exitCode = 1;
  });
}
