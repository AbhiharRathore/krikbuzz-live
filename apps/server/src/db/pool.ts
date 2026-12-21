import pg from 'pg';

// Postgres sends BIGINT as a string. Our ids and seq stay far below 2^53, so numbers are safe.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

export function createPool(databaseUrl: string): pg.Pool {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  // Without a listener, a dropped idle connection would crash the whole process.
  pool.on('error', (err) => console.error('Idle Postgres connection failed:', err.message));
  return pool;
}
