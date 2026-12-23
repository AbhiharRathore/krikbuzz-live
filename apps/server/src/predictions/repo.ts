import type pg from 'pg';

/**
 * Closes what is left of earlier matches: predictions for overs that never started, or that were
 * cut off by a new match. They earn no points.
 */
export async function voidOldPredictions(
  client: pg.ClientBase,
  matchId: string,
  currentCycle: number,
): Promise<void> {
  await client.query(
    `UPDATE predictions SET status = 'void', points = 0
     WHERE match_id = $1 AND cycle < $2 AND status = 'pending'`,
    [matchId, currentCycle],
  );
}
