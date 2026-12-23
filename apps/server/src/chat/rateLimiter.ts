import type pg from 'pg';
import { withTransaction } from '../db/pool';
import { HttpError } from '../errors';

interface Limit {
  /** What is counted. Each kind has its own limit. */
  kind: 'chat' | 'ask';
  /** So many attempts in this time. */
  most: number;
  withinMs: number;
}

/**
 * Counts an attempt of this user, or answers 429 if there were too many. The attempts are in the
 * database, so the limit also holds while two servers run during a deploy.
 */
export async function countAttempt(
  pool: pg.Pool,
  userId: number,
  { kind, most, withinMs }: Limit,
): Promise<void> {
  await withTransaction(pool, async (client) => {
    // One at a time for each user. Otherwise ten at the same moment would all count four others.
    await client.query('SELECT pg_advisory_xact_lock($1)', [userId]);
    await client.query(
      `DELETE FROM rate_events
       WHERE user_id = $1 AND kind = $2 AND at <= clock_timestamp() - $3 * interval '1 ms'`,
      [userId, kind, withinMs],
    );
    const { rows } = await client.query<{ attempts: number; oldestAgeMs: number }>(
      `SELECT count(*) AS attempts,
         extract(epoch FROM clock_timestamp() - min(at))::float * 1000 AS "oldestAgeMs"
       FROM rate_events WHERE user_id = $1 AND kind = $2`,
      [userId, kind],
    );
    const { attempts, oldestAgeMs } = rows[0]!;
    if (attempts >= most) {
      throw new HttpError(429, 'rate_limited', `At most ${most} in ${withinMs / 1000} seconds`, {
        retryAfterMs: Math.max(1, Math.ceil(withinMs - oldestAgeMs)),
      });
    }
    await client.query('INSERT INTO rate_events (user_id, kind) VALUES ($1, $2)', [userId, kind]);
  });
}
