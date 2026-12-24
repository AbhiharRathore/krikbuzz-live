import type pg from 'pg';

/**
 * Takes one call from this hour's budget. False if nothing is left. The count is in the database,
 * and one statement checks and raises it, so two servers together cannot go over it.
 */
export async function takeCall(pool: pg.Pool, purpose: string, most: number): Promise<boolean> {
  const { rows } = await pool.query<{ calls: number }>(
    `INSERT INTO llm_usage AS u (hour, purpose, calls)
     SELECT date_trunc('hour', now()), $1, 1 WHERE $2::int > 0
     ON CONFLICT (hour, purpose) DO UPDATE SET calls = u.calls + 1 WHERE u.calls < $2::int
     RETURNING calls`,
    [purpose, most],
  );
  if (rows[0]?.calls === most) {
    console.log(`LLM ${purpose}: the ${most} calls of this hour are used up`);
  }
  return rows.length === 1;
}
