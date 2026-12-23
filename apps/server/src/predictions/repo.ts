import { pointsFor } from '@krikbuzz/shared/buckets';
import type { Bucket, LeaderboardEntry, OverId, Prediction } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { withTransaction } from '../db/pool';
import { HttpError } from '../errors';
import { cycleToPredict } from '../matches/openOver';
import { lockPosition } from '../matches/repo';

export const BUCKETS = ['0-5', '6-10', '11+'] as const satisfies Bucket[];

const UNIQUE_VIOLATION = '23505';
const EXACT_HIT = pointsFor('0-5', '0-5');

export type NewPrediction = Pick<Prediction, 'innings' | 'over' | 'bucket'>;

const COLUMNS = `id, match_id AS "matchId", user_id AS "userId", cycle, innings, over, bucket,
  status, actual_runs AS "actualRuns", points, created_at AS "createdAt"`;
type Row = Omit<Prediction, 'createdAt'> & { createdAt: Date };
const toPrediction = (row: Row): Prediction => ({ ...row, createdAt: row.createdAt.getTime() });

/**
 * Stores a prediction if its over has not started. The first ball of the over needs the same
 * lock, so a prediction is either stored before that ball, and counts, or refused.
 */
export async function addPrediction(
  pool: pg.Pool,
  matchId: string,
  userId: number,
  { innings, over, bucket }: NewPrediction,
): Promise<Prediction> {
  return withTransaction(pool, async (client) => {
    const cycle = cycleToPredict(await lockPosition(client, matchId), { innings, over });
    if (cycle === null) {
      throw new HttpError(409, 'over_locked', 'This over has already started');
    }
    const { rows } = await client.query<Row>(
      `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
      [matchId, userId, cycle, innings, over, bucket],
    );
    return toPrediction(rows[0]!);
  }).catch((err: pg.DatabaseError) => {
    if (err.code !== UNIQUE_VIOLATION) throw err;
    throw new HttpError(409, 'already_predicted', 'You have already predicted this over');
  });
}

/** What this fan predicted in the match before, this one and the next, the newest over first. */
export async function listPredictions(
  pool: pg.Pool,
  matchId: string,
  userId: number,
): Promise<Prediction[]> {
  const { rows } = await pool.query<Row>(
    `SELECT ${COLUMNS} FROM predictions
     WHERE match_id = $1 AND user_id = $2
       AND cycle >= (SELECT cycle FROM matches WHERE id = $1) - 1
     ORDER BY cycle DESC, innings DESC, over DESC`,
    [matchId, userId],
  );
  return rows.map(toPrediction);
}

/** The votes for an over so far, per bucket, such as "12-30-7". */
export async function countVotes(
  db: pg.Pool | pg.ClientBase,
  matchId: string,
  { cycle, innings, over }: OverId,
): Promise<string> {
  const { rows } = await db.query<{ counts: string }>(
    `SELECT concat_ws('-', count(*) FILTER (WHERE bucket = '0-5'),
       count(*) FILTER (WHERE bucket = '6-10'), count(*) FILTER (WHERE bucket = '11+')) AS counts
     FROM predictions WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4`,
    [matchId, cycle, innings, over],
  );
  return rows[0]!.counts;
}

/**
 * Everybody who has predicted something, best first. Equal points: more exact hits, then the
 * earlier signup (decision 8).
 */
export async function getLeaderboard(
  pool: pg.Pool,
  matchId: string,
  { onlyThisMatch = false, limit }: { onlyThisMatch?: boolean; limit?: number } = {},
): Promise<LeaderboardEntry[]> {
  const { rows } = await pool.query<Omit<LeaderboardEntry, 'rank'>>(
    `SELECT u.id AS "userId", u.name, coalesce(sum(p.points), 0)::int AS points
     FROM predictions p JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
       AND (NOT $2 OR p.cycle = (SELECT cycle FROM matches WHERE id = $1))
     GROUP BY u.id
     ORDER BY points DESC, count(*) FILTER (WHERE p.points = $3) DESC, u.created_at, u.id
     LIMIT $4`,
    [matchId, onlyThisMatch, EXACT_HIT, limit ?? null],
  );
  return rows.map((row, i) => ({ rank: i + 1, ...row }));
}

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
