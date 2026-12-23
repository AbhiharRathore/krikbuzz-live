import pg from 'pg';

// Postgres sends BIGINT as a string. Our ids and seq stay far below 2^53, so numbers are safe.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

export function createPool(databaseUrl: string, max = 4): pg.Pool {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    // Supabase's free plan allows about 15 connections. During a deploy two servers share them,
    // and each also needs one for the bus and one for the ticker.
    max,
    // Without these, one lost connection could leave the simulator waiting forever.
    connectionTimeoutMillis: 5_000,
    query_timeout: 10_000,
  });
  // Without a listener, a dropped idle connection would crash the whole process.
  pool.on('error', logLostConnection);
  return pool;
}

/** Commits if `work` succeeds; otherwise undoes everything and throws its error. */
export async function withTransaction<T>(
  pool: pg.Pool,
  work: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  client.on('error', logLostConnection); // the pool only listens while a connection is idle
  let broken = false;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    // If even ROLLBACK fails, the connection is unusable; closing it also rolls back.
    await client.query('ROLLBACK').catch(() => (broken = true));
    throw err;
  } finally {
    client.off('error', logLostConnection);
    client.release(broken);
  }
}

function logLostConnection(err: Error): void {
  console.error('Lost a Postgres connection:', err.message);
}
