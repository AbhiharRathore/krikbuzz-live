import type { Ball } from '@krikbuzz/shared/types';
import type pg from 'pg';
import type { Commentator } from '../ai/commentary';
import { withTransaction } from '../db/pool';
import { HttpError } from '../errors';
import type { Bus } from '../realtime/bus';
import { newMatch } from './engine';
import { bowlIfDue } from './ticker';

// What an admin can do to the match (decision 10), besides a single `step`. There is no pause: the
// match stays live.

/** Changes the pace, from the ball after the next one. `saveBall` changes it back in time. */
export async function setSpeed(pool: pg.Pool, matchId: string, intervalMs: number): Promise<Date> {
  const { rows } = await pool.query<{ until: Date }>(
    `UPDATE matches SET interval_ms = $2, speed_until = now() + interval '10 minutes'
     WHERE id = $1 RETURNING speed_until AS until`,
    [matchId, intervalMs],
  );
  return rows[0]!.until;
}

/**
 * Drops the match as it is and bowls the first ball of the next one. The seed of the over it
 * interrupts stays secret: `verifyOver` rightly refuses an over with balls missing, and to a fan
 * that would look like cheating.
 */
export async function startNewMatch(
  pool: pg.Pool,
  bus: Bus,
  matchId: string,
  commentator?: Commentator,
): Promise<Ball | null> {
  return withTransaction(pool, async (client) => {
    // This also locks the match, so of two requests at once the second one waits, and is refused.
    const { rows } = await client.query<{ cycle: number }>(
      `UPDATE matches SET new_match_at = now(), next_ball_at = now()
       WHERE id = $1 AND (new_match_at IS NULL OR new_match_at <= now() - interval '30 s')
       RETURNING cycle`,
      [matchId],
    );
    if (!rows[0]) {
      throw new HttpError(429, 'rate_limited', 'A new match can start once every 30 seconds');
    }
    const next = newMatch(rows[0].cycle + 1);
    await client.query('UPDATE matches SET state = $2 WHERE id = $1', [matchId, next]);
    return bowlIfDue(client, bus, matchId, commentator);
  });
}
