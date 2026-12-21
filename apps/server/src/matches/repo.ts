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
  const started = 'innings' in row.state;
  return {
    seq: row.last_seq,
    cycle: row.cycle,
    state: started ? (row.state as MatchState) : null,
  };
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
  await client.query(
    `INSERT INTO balls (match_id, seq, cycle, innings, over, ball_in_over, batter, non_striker,
       bowler, runs_bat, extra_type, extra_runs, is_legal, free_hit, wicket, score)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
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
    ],
  );
}
