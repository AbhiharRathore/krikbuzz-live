import { setTimeout as sleep } from 'node:timers/promises';
import type { Ball } from '@krikbuzz/shared/types';
import type pg from 'pg';
import type { Commentator } from '../ai/commentary';
import { withTransaction } from '../db/pool';
import { HttpError } from '../errors';
import type { Bus } from '../realtime/bus';
import { bowlIfDue } from './ticker';

const SHORTEST_GAP_MS = 500; // the same as the fastest speed
const LONGEST_WAIT_MS = 5000;

/**
 * Bowls one extra ball, at least 500 ms after the latest one. The next normal ball follows a full
 * interval later. Steps that come together take turns. The turns are in the match row, so all
 * servers share one queue, and nobody holds a connection or a lock while waiting.
 */
export async function step(
  pool: pg.Pool,
  bus: Bus,
  matchId: string,
  commentator?: Commentator,
): Promise<Ball | null> {
  const giveUpAt = Date.now() + LONGEST_WAIT_MS;
  let startAt = await takeTurn(pool, matchId, giveUpAt);
  while (true) {
    await sleep(Math.max(0, startAt - Date.now()));
    const result = await bowlUnlessTooEarly(pool, bus, matchId, commentator);
    if (typeof result !== 'number') return result;
    startAt = result;
    refuseIfTooLate(startAt, giveUpAt);
  }
}

/** Reserves the first free half second, and returns when it starts. */
function takeTurn(pool: pg.Pool, matchId: string, giveUpAt: number): Promise<number> {
  return withTransaction(pool, async (client) => {
    const { latestBallAt, nextStepAt } = await lockForStep(client, matchId);
    const startAt = Math.max(Date.now(), latestBallAt + SHORTEST_GAP_MS, nextStepAt);
    refuseIfTooLate(startAt, giveUpAt);
    await client.query('UPDATE matches SET next_step_at = $2 WHERE id = $1', [
      matchId,
      new Date(startAt + SHORTEST_GAP_MS),
    ]);
    return startAt;
  });
}

/** Returns the time to try again if a normal ball came in between. */
function bowlUnlessTooEarly(
  pool: pg.Pool,
  bus: Bus,
  matchId: string,
  commentator?: Commentator,
): Promise<Ball | number | null> {
  return withTransaction(pool, async (client) => {
    const { latestBallAt } = await lockForStep(client, matchId);
    const allowedAt = latestBallAt + SHORTEST_GAP_MS;
    if (Date.now() < allowedAt) return allowedAt;
    await client.query('UPDATE matches SET next_ball_at = now() WHERE id = $1', [matchId]);
    return bowlIfDue(client, bus, matchId, commentator);
  });
}

async function lockForStep(client: pg.ClientBase, matchId: string) {
  const locked = await client.query<{ at: Date | null }>(
    'SELECT next_step_at AS at FROM matches WHERE id = $1 FOR UPDATE',
    [matchId],
  );
  // Not in the query above: that one can wait for the lock, and would then miss the ball that was
  // stored meanwhile.
  const latest = await client.query<{ at: Date }>(
    'SELECT created_at AS at FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1',
    [matchId],
  );
  return {
    nextStepAt: locked.rows[0]?.at?.getTime() ?? 0,
    latestBallAt: latest.rows[0]?.at.getTime() ?? 0,
  };
}

function refuseIfTooLate(startAt: number, giveUpAt: number): void {
  if (startAt <= giveUpAt) return;
  throw new HttpError(429, 'rate_limited', 'Too many steps are waiting', {
    retryAfterMs: startAt - giveUpAt,
  });
}
