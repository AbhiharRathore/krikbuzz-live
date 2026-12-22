import type { Ball } from '@krikbuzz/shared/types';
import type pg from 'pg';
import type { MatchState, SimulatedBall } from '../simulator/engine';

export interface LockedMatch {
  seq: number;
  cycle: number;
  /** Null until the first ball of a new match row. */
  state: MatchState | null;
}

/**
 * Takes the next seq. The UPDATE also locks the match row until the transaction ends, so only
 * one ball at a time can be bowled, and predictions can take the same lock (decision 5).
 */
export async function takeNextSeq(client: pg.ClientBase, matchId: string): Promise<LockedMatch> {
  const { rows } = await client.query<{ last_seq: number; cycle: number; state: object }>(
    `UPDATE matches SET last_seq = last_seq + 1 WHERE id = $1 RETURNING last_seq, cycle, state`,
    [matchId],
  );
  const row = rows[0];
  if (!row) throw new Error(`There is no match "${matchId}"`);
  return { seq: row.last_seq, cycle: row.cycle, state: parseState(row.state) };
}

/** A new match row has the state '{}' until its first ball. */
function parseState(state: object): MatchState | null {
  return 'innings' in state ? (state as MatchState) : null;
}

export async function saveMatchState(
  client: pg.ClientBase,
  matchId: string,
  state: MatchState,
): Promise<void> {
  await client.query('UPDATE matches SET state = $2, cycle = $3 WHERE id = $1', [
    matchId,
    state,
    state.cycle,
  ]);
}

export async function insertBall(
  client: pg.ClientBase,
  matchId: string,
  seq: number,
  ball: SimulatedBall,
): Promise<void> {
  // This server's clock, not the database's now(): it becomes serverTs, which clients compare
  // with other times from this server.
  const createdAt = new Date();
  await client.query(
    `INSERT INTO balls (match_id, seq, cycle, innings, over, ball_in_over, batter, non_striker,
       bowler, runs_bat, extra_type, extra_runs, is_legal, free_hit, wicket, score, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
    [
      matchId,
      seq,
      ball.cycle,
      ball.innings,
      ball.over,
      ball.ballInOver,
      ball.batter,
      ball.nonStriker,
      ball.bowler,
      ball.runsBat,
      ball.extraType,
      ball.extraRuns,
      ball.isLegal,
      ball.freeHit,
      ball.wicket,
      ball.score,
      createdAt,
    ],
  );
}

export interface Match {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  cycle: number;
  latestSeq: number;
  state: MatchState | null;
}

export async function listMatches(pool: pg.Pool): Promise<Match[]> {
  const { rows } = await pool.query<Match & { state: object }>(
    `SELECT id, title, team_a AS "teamA", team_b AS "teamB", cycle, last_seq AS "latestSeq", state
     FROM matches ORDER BY created_at, id`,
  );
  return rows.map((row) => ({ ...row, state: parseState(row.state) }));
}

export async function matchExists(pool: pg.Pool, matchId: string): Promise<boolean> {
  const { rowCount } = await pool.query('SELECT 1 FROM matches WHERE id = $1', [matchId]);
  return rowCount === 1;
}

/** Balls after `since`, oldest first, in the format described in docs/API.md. */
export async function listBalls(
  pool: pg.Pool,
  matchId: string,
  since: number,
  limit: number,
): Promise<Ball[]> {
  const { rows } = await pool.query<Omit<Ball, 'type' | 'serverTs'> & { createdAt: Date }>(
    `SELECT seq, match_id AS "matchId", cycle, innings, over, ball_in_over AS "ballInOver",
       batter, non_striker AS "nonStriker", bowler, runs_bat AS "runsBat",
       extra_type AS "extraType", extra_runs AS "extraRuns", is_legal AS "isLegal",
       free_hit AS "freeHit", wicket, score, created_at AS "createdAt"
     FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`,
    [matchId, since, limit],
  );
  return rows.map(({ createdAt, ...ball }) => ({
    type: 'ball',
    ...ball,
    serverTs: createdAt.getTime(),
  }));
}
